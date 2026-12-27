/** Server policy cannot be granted by browser request data. */
export function validatePreviewStorageOptions({ submissionOptions = {}, storageAdapter } = {}) {
  if (
    submissionOptions.mode !== undefined &&
    !['automatic', 'confirm'].includes(submissionOptions.mode)
  )
    throw new Error('submissionOptions.mode must be automatic or confirm.');
  if (
    submissionOptions.allowRetain !== undefined &&
    typeof submissionOptions.allowRetain !== 'boolean'
  )
    throw new Error('submissionOptions.allowRetain must be boolean.');
  if (
    submissionOptions.validateHiddenValues !== undefined &&
    typeof submissionOptions.validateHiddenValues !== 'boolean'
  )
    throw new Error('submissionOptions.validateHiddenValues must be boolean.');
  if (
    storageAdapter &&
    (typeof storageAdapter.load !== 'function' || typeof storageAdapter.save !== 'function')
  )
    throw new Error(
      'storageAdapter requires load(identity) and save(identity, { record, freshness }).'
    );
  if (submissionOptions.allowRetain && !storageAdapter)
    throw new Error('Retention requires a persistence-capable storageAdapter.');
}
