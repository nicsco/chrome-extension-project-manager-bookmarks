// notes.js

import { syncStorage } from './chrome-api.js';

const DELAY_NOTES_SAVES = 400;

const saveImmediate = (id, note) => syncStorage.set({ [id]: { note } });

const save = debounce(saveImmediate, DELAY_NOTES_SAVES);

export const notes = {
  save,
  saveImmediate,
};

function debounce(fn, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}