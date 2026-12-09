/* =========================================================================
   SHARED STUDIO UNDO / REDO HISTORY STACK (MUSIC, SOUND, INSTRUMENT, INTERACTING)
   Stores compact JSON snapshots with deduplication so every studio supports
   clean Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z and Undo/Redo header buttons.
   ========================================================================= */

export function createStudioHistory(maxDepth = 60) {
  let undoStack = [];
  let redoStack = [];
  let lastSnap = null;

  function serialize(val) {
    try {
      return JSON.stringify(val);
    } catch (_) {
      return null;
    }
  }

  return {
    reset(initialVal = null) {
      undoStack = [];
      redoStack = [];
      lastSnap = initialVal !== null ? serialize(initialVal) : null;
    },

    // Call BEFORE mutating state (pushes the pre-edit snapshot onto undoStack)
    push(val) {
      const s = serialize(val);
      if (!s) return false;
      if (undoStack.length > 0 && undoStack[undoStack.length - 1] === s) {
        return false;
      }
      undoStack.push(s);
      if (undoStack.length > maxDepth) undoStack.shift();
      redoStack.length = 0;
      lastSnap = s;
      return true;
    },

    // Commit a new post-edit snapshot automatically against lastSnap (great for text/sliders!)
    commit(newVal) {
      const next = serialize(newVal);
      if (!next) return false;
      if (lastSnap && next !== lastSnap) {
        if (undoStack.length === 0 || undoStack[undoStack.length - 1] !== lastSnap) {
          undoStack.push(lastSnap);
          if (undoStack.length > maxDepth) undoStack.shift();
        }
        redoStack.length = 0;
        lastSnap = next;
        return true;
      }
      if (!lastSnap) lastSnap = next;
      return false;
    },

    syncCurrent(val) {
      const s = serialize(val);
      if (s) lastSnap = s;
    },

    undo(currentVal) {
      if (undoStack.length === 0) return null;
      const cur = serialize(currentVal);
      let target = undoStack.pop();
      // Skip identical top snapshot if any
      while (target === cur && undoStack.length > 0) {
        target = undoStack.pop();
      }
      if (!target || target === cur) return null;
      if (cur) {
        redoStack.push(cur);
        if (redoStack.length > maxDepth) redoStack.shift();
      }
      lastSnap = target;
      try {
        return JSON.parse(target);
      } catch (_) {
        return null;
      }
    },

    redo(currentVal) {
      if (redoStack.length === 0) return null;
      const cur = serialize(currentVal);
      let target = redoStack.pop();
      while (target === cur && redoStack.length > 0) {
        target = redoStack.pop();
      }
      if (!target || target === cur) return null;
      if (cur) {
        undoStack.push(cur);
        if (undoStack.length > maxDepth) undoStack.shift();
      }
      lastSnap = target;
      try {
        return JSON.parse(target);
      } catch (_) {
        return null;
      }
    },

    canUndo() { return undoStack.length > 0; },
    canRedo() { return redoStack.length > 0; },
    undoCount() { return undoStack.length; },
    redoCount() { return redoStack.length; },

    syncButtons(undoBtn, redoBtn) {
      if (undoBtn) undoBtn.disabled = undoStack.length === 0;
      if (redoBtn) redoBtn.disabled = redoStack.length === 0;
    }
  };
}
