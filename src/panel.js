const PROJECTS_FOLDER_NAME = "MyProjects";
const PROJECT_STATUSES = {
  active: "🟢",
  completed: "✔️",
  archived: "📦",
};
const PROJECT_STATUSES_SELECT = Object.entries(PROJECT_STATUSES).reduce((acc, [key, emoji]) => {
  acc[key] = `${emoji} ${key}`;
  return acc;
}, {});

console.log("PROJECT_STATUSES_SELECT", PROJECT_STATUSES_SELECT);

const DEFAULTS = {
  projectName: "New Project",
  statusKey: "active",
  note: "default note",
  resourceName: "Resource",
};

let currentProject = null;
let showHiddenProjects = true;

document.addEventListener("DOMContentLoaded", async () => {
  await ensureFolder(PROJECTS_FOLDER_NAME);

  chrome.storage.local.get(['lastOpenedProjectId'], async (result) => {
    const lastId = result.lastOpenedProjectId;
    await loadProjects(lastId);
  });

  document.getElementById("add-project").addEventListener("click", async () => {
    const newProject = await createNewProject();
    await loadProjects(newProject.id);
  });

  document.getElementById("toggle-hidden").addEventListener("click", () => {
    showHiddenProjects = !showHiddenProjects;
    loadProjects(currentProject?.id);
  });
});

async function ensureFolder(folderName) {
  return new Promise((resolve, reject) => {
    chrome.bookmarks.search({ title: folderName }, (results) => {
      if (results.length) return resolve(results[0].id);

      chrome.bookmarks.create({ title: folderName }, (folder) =>
        folder ? resolve(folder.id) : reject(new Error("Failed to create folder"))
      );
    });
  });
}

async function loadProjects(selectProjectId = null) {

  let projectSelected = false; 
  const renderProject = async (project) => {
    projectSelected = true;
    const p = { 
      id: project.id,
      bookmarkId: project.id,
      name: project.title
    };
    await renderProjectDetails(p);
  };

  const listContainer = document.getElementById("project-lists");
  listContainer.innerHTML = "";

  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME);
  const projects = await new Promise((resolve) =>
    chrome.bookmarks.getChildren(rootId, resolve)
  );

  const visibleProjects = projects.filter((project) =>
    showHiddenProjects || parseProjectName(project.title).status === PROJECT_STATUSES.active
  );

  const list = document.createElement("ul");
  list.className = "project-list";
  listContainer.appendChild(list);

  for (const project of visibleProjects) {
    const { status: emoji, name: nameOnly } = parseProjectName(project.title);
    const statusKey = Object.keys(PROJECT_STATUSES).find((k) => PROJECT_STATUSES[k] === emoji) || "active";

    const li = document.createElement("li");
    li.className = `project-${statusKey}`;
    li.textContent = project.title;
    li.dataset.projectId = project.id;

    li.addEventListener("click", async () => {
      currentProject = { id: project.id, bookmarkId: project.id, name: project.title };
      await renderProjectDetails(currentProject);
    });

    list.appendChild(li);

    if (selectProjectId === project.id) {
      await renderProject(project);
    }
    
  };

  if (!projectSelected && visibleProjects.length > 0) {
    const firstProject = visibleProjects[0];
    await renderProject(firstProject);
  }
}

function extractStatusFromName(name) {
  return Object.values(PROJECT_STATUSES).find((emoji) => name.includes(emoji)) || PROJECT_STATUSES.active;
}

async function createNewProject() {
  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME);
  const title = `${PROJECT_STATUSES.active} ${DEFAULTS.projectName}`;

  return new Promise((resolve) => {
    chrome.bookmarks.create({ parentId: rootId, title }, async (project) => {
      await chrome.bookmarks.create({ parentId: project.id, title: DEFAULTS.resourceName });
      await saveProjectNote(project.id, DEFAULTS.note);
      resolve({ id: project.id, bookmarkId: project.id, name: title });
    });
  });
}

async function bookmarkExists(bookmarkId) {
  try {
    const [bookmark] = await new Promise((resolve) =>
      chrome.bookmarks.get(bookmarkId, resolve)
    );
    return !!bookmark;
  } catch {
    return false;
  }
}

async function renderProjectDetails(project) {
  const exists = await bookmarkExists(project.bookmarkId);
  if (!exists) {
    console.warn(`Project with ID ${project.bookmarkId} no longer exists.`);
    chrome.storage.local.remove("lastOpenedProjectId");
    return;
  }

  chrome.storage.local.set({ lastOpenedProjectId: project.id });

  const container = document.getElementById("project-details");
  container.innerHTML = "";

  const resources = await new Promise((resolve) =>
    chrome.bookmarks.getChildren(project.bookmarkId, resolve)
  );
  const note = await getProjectNote(project.id);
  const { status: emoji, name: cleanName } = parseProjectName(project.name);

  const { clone, title, status, notes, resourcesEl, footer } = fetchTemplateParts("project-details-template", {
    title: ".project-title",
    status: ".project-status",
    notes: ".project-notes",
    resourcesEl: ".project-resources",
    footer: ".project-footer",
  });

  const titleEl = createInlineEditableElement("h2", cleanName, "project-title clickable", async (val) => {
    const newName = `${emoji} ${val.trim()}`;
    const updated = await chrome.bookmarks.update(project.bookmarkId, { title: newName });
    project.name = updated.title;
    await loadProjects(updated.id);
  });
  title.replaceWith(titleEl)

  const statusEl = createStatusEl(project, emoji);
  status.replaceWith(statusEl);

  const noteEl = createInlineEditableElement("div", note, "clickable project-note", async (val) => {
    await saveProjectNote(project.id, val);
    await renderProjectDetails(project);
  }, { multiline: true });
  notes.appendChild(noteEl);

  for (const res of resources) {
    const block = await makeResourceBlock(res, project);
    resourcesEl.appendChild(block);
  }

  footer.appendChild(createAddResourceButton(project));
  footer.appendChild(createDeleteProjectIcon(project));

  container.appendChild(clone);
}

async function moveProjectToStatus(project, newStatus) {
  const emoji = PROJECT_STATUSES[newStatus] || PROJECT_STATUSES.active;
  const { name } = parseProjectName(project.name);
  const newTitle = `${emoji} ${name}`;
  await chrome.bookmarks.update(project.bookmarkId, { title: newTitle });
}

function saveProjectNote(id, note) {
  return new Promise((resolve) =>
    chrome.storage.sync.set({ [id]: { note } }, resolve)
  );
}

function getProjectNote(id) {
  return new Promise((resolve) => {
    chrome.storage.sync.get([id], (result) => {
      resolve(result[id]?.note || "");
    });
  });
}

async function makeResourceBlock(resource, project) {
  const {
    clone, title, addIcon, openIcon, deleteIcon, container,
  } = fetchTemplateParts("resource-template", {
    title: ".resource-title",
    addIcon: ".fa-star-o",
    openIcon: ".fa-external-link",
    deleteIcon: ".resource-delete-icon",
    container: ".resource-container",
  });

  title.textContent = resource.title;
  title.addEventListener("click", () =>
    enableInlineEditing(title, resource.title, async (val) => {
      await chrome.bookmarks.update(resource.id, { title: val });
      await renderProjectDetails(project);
    })
  );

  addIcon.addEventListener("click", async () => {
    const { url, title } = await getCurrentTab();
    await chrome.bookmarks.create({ parentId: resource.id, url, title });
    await renderProjectDetails(project);
  });

  openIcon.addEventListener("click", () => {
    chrome.bookmarks.getChildren(resource.id, (bookmarks) => {
      const urls = bookmarks.filter((bm) => bm.url).map((bm) => bm.url);
      if (urls.length) chrome.windows.create({ url: urls, focused: true });
    });
  });

  const bookmarks = await new Promise((resolve) =>
    chrome.bookmarks.getChildren(resource.id, resolve)
  );
  bookmarks.forEach((bm) => {
    if (bm.url) container.appendChild(renderBookmarkItem(bm));
  });

  deleteIcon.addEventListener("click", async () => {
    if (!confirm(`Delete the resource group "${resource.title}"?`)) return;
    await chrome.bookmarks.removeTree(resource.id);
    await renderProjectDetails(project);
  });

  return clone.firstElementChild;
}

function renderBookmarkItem(bookmark) {
  const {
    clone, icon, link, urlText, editIcon, deleteIcon,
  } = fetchTemplateParts("bookmark-template", {
    icon: "i",
    link: ".bookmark-title",
    urlText: ".bookmark-url",
    editIcon: ".bookmark-edit-icon",
    deleteIcon: ".bookmark-delete-icon",
  });

  icon.className = 'fa fa-link';
  link.href = bookmark.url;
  link.textContent = bookmark.title;
  urlText.textContent = bookmark.url;

  editIcon.addEventListener("click", () => {
    enableInlineEditing(link, bookmark.title, async (val) => {
      await chrome.bookmarks.update(bookmark.id, { title: val });
      await renderProjectDetails(currentProject);
    });
  });

  deleteIcon.addEventListener("click", async () => {
    if (!confirm(`Delete bookmark "${bookmark.title}"?`)) return;
    await chrome.bookmarks.remove(bookmark.id);
    await renderProjectDetails(currentProject);
  });

  return clone.firstElementChild;
}

function createAddResourceButton(project) {
  const block = document.createElement("div");
  block.className = "add-resource-block";
  block.innerHTML = `<i class="fa fa-plus"></i><span>Add Resource</span>`;

  block.addEventListener("click", async () => {
    if (!project?.bookmarkId) return;
    await chrome.bookmarks.create({
      parentId: project.bookmarkId,
      title: "New Resource",
    });
    await renderProjectDetails(project);
  });

  return block;
}

function enableInlineEditing(el, currentValue, onSave, options = {}) {
  const {
    multiline = false,
    className = "project-title-input"
  } = options;

  const input = multiline ? document.createElement("textarea") : document.createElement("input");
  if (!multiline) input.type = "text";

  input.value = currentValue;
  input.className = className;

  const finishEdit = () => {
    const val = input.value.trim();
    val && val !== currentValue ? onSave(val) : revert();
  };

  const revert = () => {
    el.textContent = currentValue;
    input.replaceWith(el);
  };

  input.addEventListener("blur", finishEdit);
  input.addEventListener("keydown", (e) => {
    if (!multiline && e.key === "Enter") input.blur();
    if (e.key === "Escape") revert();
  });

  el.replaceWith(input);
  input.focus();
}

function createInlineEditableElement(tag, text, className, onSave, options = {}) {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  el.style.whiteSpace = "pre-wrap";
  el.addEventListener("click", () => enableInlineEditing(el, text, onSave, options));
  return el;
}

function createStatusEl(project, emoji) {
  const statusDiv = document.createElement("div");
  statusDiv.textContent = emoji;
  statusDiv.className = "project-status clickable";

  statusDiv.addEventListener("click", () => {
    const select = document.createElement("select");
    Object.entries(PROJECT_STATUSES).forEach(([key, symbol]) => {
      const option = new Option(`${symbol} ${key}`, key);
      if (symbol === emoji) option.selected = true;
      select.appendChild(option);
    });

    select.addEventListener("change", async () => {
      await moveProjectToStatus(project, select.value);
      await loadProjects(project.id);
    });

    select.addEventListener("blur", () => {
      const selectedSymbol = PROJECT_STATUSES[select.value] || emoji;
      select.replaceWith(createStatusEl(project, selectedSymbol));
    });

    statusDiv.replaceWith(select);
    select.focus();
  });

  return statusDiv;
}

function createDeleteProjectIcon(project) {
  const icon = document.createElement("i");
  icon.title = "Delete this project";
  icon.className = "fa fa-trash-o project-delete-icon";

  icon.addEventListener("click", async () => {
    if (!confirm(`Delete project "${project.name}"?`)) return;

    try {
      await chrome.bookmarks.removeTree(project.bookmarkId);
    } catch (error) {
      console.warn(`Failed to delete project "${project.name}" with ID ${project.bookmarkId}:`, error);
    }

    // Regardless of success/failure, update the UI
    currentProject = null;
    document.getElementById("project-details").innerHTML = "";
    loadProjects();
  });

  return icon;
}

function getCurrentTab() {
  return new Promise((resolve) =>
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) =>
      resolve({ url: tab.url, title: tab.title })
    )
  );
}

function fetchTemplate(templateId, selector = null) {
  const template = document.getElementById(templateId);
  if (!template) throw new Error(`Template #${templateId} not found`);
  const clone = template.content.cloneNode(true);
  return selector ? clone.querySelector(selector) : clone;
}

function fetchTemplateParts(templateId, selectors = {}) {
  const template = document.getElementById(templateId);
  if (!template) throw new Error(`Template #${templateId} not found`);
  const clone = template.content.cloneNode(true);
  const parts = {};
  for (const [key, selector] of Object.entries(selectors)) {
    const el = clone.querySelector(selector);
    if (!el) {
      console.warn(`Selector "${selector}" not found in template "${templateId}"`);
    }
    parts[key] = el;
  }
  return { clone, ...parts };
}

function parseProjectName(name) {
  const regex = /^(\u{1F7E2}|\u{2714}\u{FE0F}|\u{1F4E6})\s*(.*?)\s*$/u;
  const match = name.match(regex);
  return match
    ? { status: match[1], name: match[2] }
    : { status: PROJECT_STATUSES.active, name };
}
