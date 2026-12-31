let pickedUri = null;

export function setPickedDocument(uri) {
  pickedUri = uri;
}

export async function pickDocument() {
  if (pickedUri === null) {
    return { canceled: true, assets: null };
  }
  return { canceled: false, assets: [{ uri: pickedUri }] };
}

export async function shareFile() {}
