// chrome-api.js

export const bookmarks = {
  get: id =>
    new Promise((resolve, reject) =>
      chrome.bookmarks.get(id, result =>
        chrome.runtime.lastError
          ? reject(chrome.runtime.lastError)
          : resolve(result)
      )
    ),

  getChildren: id =>
    new Promise((resolve, reject) =>
      chrome.bookmarks.getChildren(id, result =>
        chrome.runtime.lastError
          ? reject(chrome.runtime.lastError)
          : resolve(result)
      )
    ),

  create: bookmark =>
    new Promise((resolve, reject) =>
      chrome.bookmarks.create(bookmark, result =>
        chrome.runtime.lastError
          ? reject(chrome.runtime.lastError)
          : resolve(result)
      )
    ),

  update: (id, changes) =>
    new Promise((resolve, reject) =>
      chrome.bookmarks.update(id, changes, result =>
        chrome.runtime.lastError
          ? reject(chrome.runtime.lastError)
          : resolve(result)
      )
    ),

  move: (id, destination) =>
    new Promise((resolve, reject) =>
      chrome.bookmarks.move(id, destination, result =>
        chrome.runtime.lastError
          ? reject(chrome.runtime.lastError)
          : resolve(result)
      )
    ),

  remove: id =>
    new Promise((resolve, reject) =>
      chrome.bookmarks.remove(id, () =>
        chrome.runtime.lastError ? reject(chrome.runtime.lastError) : resolve()
      )
    ),

  removeTree: id =>
    new Promise((resolve, reject) =>
      chrome.bookmarks.removeTree(id, () =>
        chrome.runtime.lastError ? reject(chrome.runtime.lastError) : resolve()
      )
    ),

  search: query =>
    new Promise((resolve, reject) =>
      chrome.bookmarks.search(query, results =>
        chrome.runtime.lastError
          ? reject(chrome.runtime.lastError)
          : resolve(results)
      )
    )
}

export const favicon = {
  get: (url, size = 32) => {
    const faviconUrl = new URL(chrome.runtime.getURL("/_favicon/"));
    faviconUrl.searchParams.set("pageUrl", url);
    faviconUrl.searchParams.set("size", size.toString());
    return faviconUrl.toString();
  }
}

const storage = {
  get: (keys, area = 'sync') =>
    new Promise((resolve, reject) =>
      chrome.storage[area].get(keys, result =>
        chrome.runtime.lastError
          ? reject(chrome.runtime.lastError)
          : resolve(result)
      )
    ),

  set: (items, area = 'sync') =>
    new Promise((resolve, reject) =>
      chrome.storage[area].set(items, () =>
        chrome.runtime.lastError ? reject(chrome.runtime.lastError) : resolve()
      )
    ),

  remove: (keys, area = 'sync') =>
    new Promise((resolve, reject) =>
      chrome.storage[area].remove(keys, () =>
        chrome.runtime.lastError ? reject(chrome.runtime.lastError) : resolve()
      )
    )
}

export const localStorage = {
  get: (keys) => storage.get(keys, 'local'),
  set: (items) => storage.set(items, 'local'),
  remove: (keys) => storage.remove(keys, 'local')
}

export const syncStorage = {
  get: (keys) => storage.get(keys, 'sync'),
  set: (items) => storage.set(items, 'sync'),
  remove: (keys) => storage.remove(keys, 'sync')
}
