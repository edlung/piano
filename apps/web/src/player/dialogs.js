import { elements } from "./elements.js";

/** @param {import("./api.ts").Player} player */
export function createDialogs(player) {
  // ---------------------------------------------------------------------------
  // Dialog keyboard & backdrop helpers
  // ---------------------------------------------------------------------------

  function closeDialogOnEscape(dialog) {
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dialog.close();
      }
    });
  }

  function closeDialogOnBackdrop(dialog) {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) {
        dialog.close();
      }
    });
  }

  // Wire Escape + backdrop close for all dialogs
  [elements.audioImportDialog, elements.confirmDialog, elements.shortcutsDialog].forEach((dlg) => {
    if (!dlg) return;
    closeDialogOnEscape(dlg);
    closeDialogOnBackdrop(dlg);
  });

  // ---------------------------------------------------------------------------
  // Accessibility: Announce helper for live regions
  // ---------------------------------------------------------------------------

  /**
   * Announce a message to screen readers via the dedicated live region.
   * Uses a double-write technique to ensure re-announcement of repeated messages.
   */
  function announce(message) {
    if (!elements.practiceAnnouncement) return;
    // Clear then set to force re-announcement even for identical messages
    elements.practiceAnnouncement.textContent = "";
    requestAnimationFrame(() => {
      elements.practiceAnnouncement.textContent = message;
    });
  }

  // ---------------------------------------------------------------------------
  // Confirm dialog helper — replaces window.confirm
  // ---------------------------------------------------------------------------

  function showConfirmDialog(title, message) {
    return new Promise((resolve) => {
      if (!elements.confirmDialog) {
        // Fallback to native confirm if dialog element is missing
        resolve(window.confirm(message));
        return;
      }
      elements.confirmDialogTitle.textContent = title;
      elements.confirmDialogMessage.textContent = message;
      elements.confirmDialogCancel.focus();

      const cleanup = () => {
        elements.confirmDialog.removeEventListener("close", onClose);
        elements.confirmDialogCancel.removeEventListener("click", onCancel);
        elements.confirmDialogOk.removeEventListener("click", onOk);
      };

      const onOk = () => {
        cleanup();
        elements.confirmDialog.close();
        resolve(true);
      };
      const onCancel = () => {
        cleanup();
        elements.confirmDialog.close();
        resolve(false);
      };
      const onClose = () => {
        cleanup();
        resolve(false);
      };

      elements.confirmDialogCancel.addEventListener("click", onCancel);
      elements.confirmDialogOk.addEventListener("click", onOk);
      elements.confirmDialog.addEventListener("close", onClose, { once: true });
      elements.confirmDialog.showModal();
      elements.confirmDialogCancel.focus();
    });
  }

  return {
    announce, showConfirmDialog,
  };
}
