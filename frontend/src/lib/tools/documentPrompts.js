// The tool pages' Switch, Rename and Delete prompts, over one toolDocuments
// collection. `noun` is "drawing" or "recipe".
import { get } from "svelte/store";
import { confirmModal, promptModal } from "../modals.js";
import { toastDocumentError } from "./documentResolution.js";
import { planDeleteDocument } from "./toolDocuments.js";
import DocumentSwitcher from "./DocumentSwitcher.svelte";
import DeleteDocument from "./DeleteDocument.svelte";

const capitalised = (noun) => noun.charAt(0).toUpperCase() + noun.slice(1);

export function switchDocument(modalStore, documents, noun, toggleAction) {
  modalStore.trigger({
    type: "component",
    component: { ref: DocumentSwitcher, props: { documents, noun } },
    toggleAction,
  });
}

export function renameDocument(modalStore, documents, id, noun) {
  const doc = documents.find
    ? documents.find(id)
    : get(documents).items.find((d) => d.id === id || d.clientKey === id);
  if (!doc) return;
  modalStore.trigger(
    promptModal({
      title: `Rename ${noun}`,
      value: doc.name,
      valueAttr: { type: "text", required: true },
      buttonTextSubmit: "Rename",
      response: (name) => {
        if (typeof name === "string") documents.rename(doc.id, name);
      },
    }),
  );
}

// An empty document goes at once; one with content asks first, and one
// with Artifacts asks whether to remove them too (DeleteDocument.svelte).
// Unopened persisted documents load their body on demand first so `attached`
// and `isEmpty` are accurate.
export async function deleteDocument(modalStore, documents, id, noun, isEmpty, { toastStore } = {}) {
  let plan;
  try {
    plan = await planDeleteDocument(documents, id, isEmpty);
  } catch (err) {
    toastDocumentError(toastStore, `Couldn't load ${noun}`, err, noun);
    return;
  }
  const { action, doc } = plan;
  if (action === "none" || !doc) return;

  const removeNow = async () => {
    try {
      await documents.remove(doc.id);
    } catch (err) {
      toastDocumentError(toastStore, `Couldn't delete ${noun}`, err, noun);
    }
  };

  if (action === "artifacts") {
    modalStore.trigger({
      type: "component",
      component: { ref: DeleteDocument, props: { documents, docId: doc.id, noun } },
    });
    return;
  }
  if (action === "delete") {
    await removeNow();
    return;
  }
  modalStore.trigger(
    confirmModal({
      title: `Delete ${noun}?`,
      body: `${doc.name} will be gone.`,
      buttonTextConfirm: `Delete ${capitalised(noun)}`,
      response: (confirmed) => {
        if (confirmed) removeNow();
      },
    }),
  );
}
