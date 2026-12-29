import { MAX_FILE_BYTES } from '../save/save-file.js';

const element = (id) => document.getElementById(id);
/** A message for after the restart, kept for this tab only. */
const MESSAGE = 'open-world:message';
const STALE = 'A saved game was loaded in another tab. Nothing from this tab is kept any more: reload this page.';
const FILE_NAME = 'open-world-save.json';

/** Menu buttons that write the save to a file and read one back. */
export function createSaveMenu({ save, hud }, restart = () => location.reload()) {
  const picker = element('save-file');
  const confirm = element('save-confirm');
  const note = element('save-note');
  let waiting = null; // checked contents of a file, until the player agrees

  const settle = (text) => {
    waiting = null;
    confirm.hidden = true;
    note.textContent = text;
  };

  const NEWER = 'This browser holds a game saved by a newer version. It is left alone, so nothing from this visit is kept.';
  if (save.newer) settle(NEWER);
  save.onStale = () => {
    settle(STALE);
    hud?.toast(STALE, 12);
  };
  try {
    const message = sessionStorage.getItem(MESSAGE);
    sessionStorage.removeItem(MESSAGE);
    if (message) {
      settle(message);
      hud?.toast(message, 12);
    }
  } catch {
    // Blocked: then there was nothing to say either.
  }
  element('save-export').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([save.toFile()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = FILE_NAME;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    settle(`Saved as ${FILE_NAME} in your downloads.`);
  });
  element('save-import').addEventListener('click', () => picker.click());
  picker.addEventListener('change', async () => {
    const [file] = picker.files;
    if (!file) return;
    settle('');
    let result;
    try {
      result = file.size > MAX_FILE_BYTES ? { error: 'That file is too large to be a saved game.' } : save.checkFile(await file.text());
    } catch {
      result = { error: 'That file could not be read.' };
    }
    picker.value = ''; // so that the same file can be picked again
    if (result.error) return settle(`${result.error} Nothing was changed.`);
    waiting = result.data;
    const times = result.times === 1 ? '1 best time' : `${result.times} best times`;
    element('save-question').textContent = `This file holds settings and ${times}. It replaces what is saved in this browser, and the game restarts.`;
    confirm.hidden = false;
    element('save-replace').focus();
  });
  element('save-cancel').addEventListener('click', () => settle('Nothing was changed.'));
  element('save-replace').addEventListener('click', () => {
    const done = save.replace(waiting);
    if (done) {
      if (done.missing) {
        try {
          sessionStorage.setItem(MESSAGE, `The saved game was loaded, but there was no room for ${done.missing === 1 ? '1 ghost' : `${done.missing} ghosts`}. All best times are there.`);
        } catch {
          // Only the message is lost.
        }
      }
      restart();
    } else if (save.newer) settle(NEWER);
    else settle('This browser does not let the game store anything, so the file was not loaded.');
  });
}
