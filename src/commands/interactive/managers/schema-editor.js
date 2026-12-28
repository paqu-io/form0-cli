import fs from 'fs-extra';
import { FIELD_SPECS, flattenFields } from 'form0-core';
import { colors } from '../../../utils/theme.js';
import { t } from '../../../utils/i18n.js';
import { showSchemaPreview } from '../../../utils/display-utils.js';
import { createFieldTemplate } from '../../../utils/field-template.js';
import { buildSchemaAuthoringIndex } from '../../../utils/schema-authoring-tree.js';
import { diagnosticLines, readerLines } from '../../../schema-edit/diagnostic-lines.js';
import { editJson } from '../../../schema-edit/external-editor.js';
import { renamingLines } from '../../../schema-edit/renaming-lines.js';
import {
  addField,
  applyOperation,
  editNode,
  editableOf,
  isContainer,
  moveField,
  placeAt,
  removeField,
} from '../../../schema-edit/field-operations.js';

const POSITIONS = ['before', 'after', 'inside'];

const say = (name, values) => t(`interactive.schemaEdit.${name}`, values);
const refuse = (name, values) => console.log(colors.error(say(name, values)));
const labelOf = (element) =>
  element.label || element.data_name || element.key || element.type || 'Unnamed';
const typeNamed = (input) =>
  Object.keys(FIELD_SPECS).find((type) => type.toLowerCase() === input.toLowerCase());

function isInside(node, ancestor) {
  for (let up = node.parent; up; up = up.parent) if (up === ancestor) return true;
  return false;
}

/**
 * The shell's schema edit mode: each command is one of form0-core's operations on a field, by the id
 * the preview shows, and is written to the form's file at once.
 */
export class SchemaEditor {
  constructor(schemaManager, engineRunner, serverManager, readline, shellCore) {
    this.schemaManager = schemaManager;
    this.engineRunner = engineRunner;
    this.serverManager = serverManager;
    this.readline = readline;
    this.shellCore = shellCore;
    this.active = false;
  }

  isActive() {
    return this.active;
  }

  enter() {
    if (!this.hasSchema()) return;
    this.active = true;
    this.shellCore?.setSchemaMode(true);
    console.log(colors.accent1(say('entered')));
    console.log(colors.textSecondary(say('helpHint')));
  }

  exit() {
    this.active = false;
    this.shellCore?.setSchemaMode(false);
    console.log(colors.success(say('exited')));
  }

  async handleCommand(input) {
    const [command, ...args] = input.trim().split(/\s+/);
    switch (command.toLowerCase()) {
      case 'help':
      case 'h':
        return this.showHelp();
      case 'preview':
      case 'p':
        return this.preview();
      case 'add':
        return this.handleAdd(args);
      case 'edit':
        return this.handleEdit(args);
      case 'remove':
      case 'rm':
      case 'del':
      case 'delete':
        return this.handleRemove(args);
      case 'move':
      case 'mv':
        return this.handleMove(args);
      case 'ai':
        return this.shellCore.aiManager.enter();
      case 'exit':
      case 'quit':
      case 'q':
        return this.exit();
      default:
        refuse('unknownCommand', { command });
        console.log(colors.textSecondary(say('helpHint')));
    }
  }

  showHelp() {
    console.log(colors.header('\n' + say('helpTitle')));
    console.log(colors.textSecondary(say('helpNotation')));
    console.log();
    for (const line of [
      'helpPreview',
      'helpAdd',
      'helpAddInside',
      'helpEdit',
      'helpMove',
      'helpMoveInside',
      'helpRemove',
      'helpAi',
      'helpExit',
    ])
      console.log(colors.text(say(line)));
    console.log();
  }

  preview() {
    if (this.hasSchema())
      showSchemaPreview(structuredClone(this.schemaManager.getCurrentSchema()), { showIds: true });
  }

  async handleAdd([typeInput, positionInput, idInput]) {
    if (!this.hasSchema()) return;
    if (!typeInput || !positionInput || !idInput) return refuse('usageAdd');
    const type = typeNamed(typeInput);
    if (!type) {
      refuse('invalidType', { type: typeInput });
      const types = Object.keys(FIELD_SPECS).sort().join(', ');
      return console.log(colors.textSecondary(say('availableTypes', { types })));
    }
    const [target] = this.findNodes(idInput) ?? [];
    const position = target && this.readPosition(positionInput, target, 'usageAdd', 'protectedAdd');
    if (!position) return;
    const taken = this.dataNames();
    const template = createFieldTemplate(type, { taken });
    // A section can't be empty, so it is offered with a first field.
    if (FIELD_SPECS[type].attributes.elements?.required)
      template.elements = [createFieldTemplate('TextField', { taken })];
    await this.edit(template, (field) => {
      if (field.type !== type) return void refuse('typeLocked');
      // The key comes from the name, which the template leaves to the person.
      const { key: _key, ...added } = field;
      return this.apply(addField(added, placeAt(target, position)), 'added', labelOf(field));
    });
  }

  async handleEdit([idInput]) {
    const [node] = this.findNodes(idInput) ?? [];
    if (!node) return;
    if (node.virtual?.kind === 'protected') return refuse('protectedEdit');
    const { element, virtual } = node;
    const isField = !virtual || virtual.kind === 'plan';
    await this.edit(editableOf(node), (edited) => {
      if (isField && edited.type !== element.type) return void refuse('typeLocked');
      const operation = editNode(node, edited);
      if (operation) return this.apply(operation, 'edited', labelOf(isField ? edited : element));
      console.log(colors.textSecondary(say('unchanged')));
      return true;
    });
  }

  async handleRemove([idInput]) {
    const [node] = this.findNodes(idInput) ?? [];
    if (!node) return;
    const { element, virtual } = node;
    if (virtual && virtual.kind !== 'plan') return refuse('protectedRemove');
    const label = labelOf(element);
    const schema = this.schemaManager.getCurrentSchema();
    // What can't be removed is said before anything is asked.
    const result = applyOperation(schema, removeField(node));
    const [{ references } = {}] = result.wrong;
    if (references) {
      refuse(isContainer(element) ? 'stillReadInside' : 'stillRead', { label });
      return console.log(readerLines(schema, references).join('\n'));
    }
    if (!result.schema) return this.printRefusal(result);
    const count = flattenFields(element.elements).length;
    if (!(await this.confirm(say('confirmRemove', { label, count }))))
      return console.log(colors.textSecondary(say('removeCancelled')));
    await this.save(result, 'removed', label);
  }

  async handleMove([sourceInput, positionInput, targetInput]) {
    const [source, target] = this.findNodes(sourceInput, targetInput) ?? [];
    if (!source) return;
    if (source.virtual) return refuse('protectedMove');
    if (source === target) return refuse('moveSameTarget');
    if (isInside(target, source)) return refuse('moveIntoDescendant');
    const position = this.readPosition(positionInput, target, 'usageMove', 'protectedMove');
    if (!position) return;
    const operation = moveField(source, placeAt(target, position));
    if (!operation) return refuse('otherElement');
    await this.apply(operation, 'moved', labelOf(source.element));
  }

  hasSchema() {
    if (this.schemaManager.getCurrentSchema()) return true;
    console.log(colors.error(t('common.noSchemaLoaded')));
    return false;
  }

  /** Every data name of the form, those of its plans' questions too. */
  dataNames() {
    const { nodes } = buildSchemaAuthoringIndex(
      this.schemaManager.getCurrentSchema().form.elements || []
    );
    return new Set(nodes.map(({ element }) => element.data_name));
  }

  /** What the ids of the preview stand for, or nothing once it is said which one is wrong. */
  findNodes(...inputs) {
    if (!this.hasSchema()) return null;
    const ids = inputs.map((input) => Number.parseInt(input, 10));
    const invalid = ids.findIndex((id) => !Number.isInteger(id) || id <= 0);
    if (invalid !== -1) return void refuse('invalidId', { id: inputs[invalid] });
    const { byId } = buildSchemaAuthoringIndex(
      this.schemaManager.getCurrentSchema().form.elements || []
    );
    const unknown = ids.find((id) => !byId.has(id));
    if (unknown !== undefined) return void refuse('idNotFound', { id: unknown });
    return ids.map((id) => byId.get(id));
  }

  /** `before`, `after` or `inside`, if a field can go there; else nothing, once it is said why. */
  readPosition(input, target, usage, protectedName) {
    const position = input?.toLowerCase();
    if (!POSITIONS.includes(position)) return void refuse(usage);
    const isElementOfPlan = target.virtual?.kind === 'predefined';
    if (target.virtual && !(isElementOfPlan && position === 'inside'))
      return void refuse(protectedName);
    if (position === 'inside' && !isElementOfPlan && !isContainer(target.element))
      return void refuse('insideRequiresSection');
    return position;
  }

  edit(initial, accept) {
    const confirm = (question) => this.confirm(question);
    return editJson(initial, { readline: this.readline, confirm, accept });
  }

  /**
   * Does an operation and writes the form, unless that brings an error to it, or the person doesn't
   * want what a new name changes elsewhere.
   */
  async apply(operation, done, label) {
    const schema = this.schemaManager.getCurrentSchema();
    const result = applyOperation(schema, operation);
    if (!result.schema) return this.printRefusal(result);
    if (result.renaming) {
      console.log(renamingLines(schema, result.renaming).join('\n'));
      if (!(await this.confirm(say('confirmRename')))) return false;
    }
    await this.save(result, done, label);
    return true;
  }

  printRefusal({ wrong }) {
    refuse('notSaved');
    console.log(diagnosticLines(wrong).join('\n'));
    return false;
  }

  async save({ schema, left }, done, label) {
    await fs.writeJson(this.schemaManager.getCurrentSchemaPath(), schema, { spaces: 2 });
    this.schemaManager.currentSchema = schema;
    this.engineRunner?.resetEngine();
    this.serverManager?.updateDevServerSchema();
    console.log(colors.success(say(done, { label })));
    if (left.length === 0) return;
    console.log(colors.warning(say('savedWithWarnings')));
    console.log(colors.textSecondary(diagnosticLines(left).join('\n')));
  }

  async confirm(message) {
    if (!this.readline) return false;
    return new Promise((resolve) => {
      this.readline.question(colors.warning(message), (answer) =>
        resolve(/^y(es)?$/i.test(answer.trim()))
      );
    });
  }
}
