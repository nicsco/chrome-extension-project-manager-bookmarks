const PROJECTS_FOLDER_NAME = "MyProjects";
const PROJECT_STATUSES = {
  active: "🟢",
  completed: "✔️",
  archived: "📦",
};

const DEFAULTS = {
  projectName: "New Project",
  statusKey: "active",
  note: "default note",
  resourceName: "Resource",
};

const DEFAULT_PROJECT_NAME = "New Project";
const DEFAULT_NOTE = "default note";
const DEFAULT_RESOURCE_NAME = "Resource";

let currentProject = null;
let showHiddenProjects = true;

document.addEventListener("DOMContentLoaded", async () => {
  await ensureFolder(PROJECTS_FOLDER_NAME);
  await loadProjects();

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
  const listContainer = document.getElementById("project-lists");
  listContainer.innerHTML = "";

  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME);
  const projects = await new Promise((resolve) =>
    chrome.bookmarks.getChildren(rootId, resolve)
  );

  const visibleProjects = projects.filter((project) =>
    showHiddenProjects || extractStatusFromName(project.title) === PROJECT_STATUSES.active
  );

  const list = document.createElement("ul");
  list.className = "project-list";
  listContainer.appendChild(list);

  visibleProjects.forEach((project) => {
    const { status: emoji, name: nameOnly } = parseProjectName(project.title);
    const statusKey = Object.keys(PROJECT_STATUSES).find((k) => PROJECT_STATUSES[k] === emoji) || "active";

    const li = document.createElement("li");
    li.className = `project-${statusKey}`;
    li.textContent = project.title;
    li.dataset.projectId = project.id;

    li.addEventListener("click", async () => {
      currentProject = { id: project.id, bookmarkId: project.id, name: project.title, status: statusKey };
      await renderProjectDetails(currentProject);
    });

    list.appendChild(li);

    if (selectProjectId === project.id) {
      currentProject = { 
        id: project.id,
        bookmarkId: project.id,
        name: project.title,
        status: statusKey
      };
      renderProjectDetails(currentProject);
    }
  });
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

async function renderProjectDetails(project) {
  const container = document.getElementById("project-details");
  container.innerHTML = "";

  const resources = await new Promise((resolve) =>
    chrome.bookmarks.getChildren(project.bookmarkId, resolve)
  );
  const note = await getProjectNote(project.id);
  const { status: emoji, name: cleanName } = parseProjectName(project.name);

  const title = createEditableElement("h2", cleanName, "clickable", async (val) => {
    const newName = `${emoji} ${val.trim()}`;
    const updated = await chrome.bookmarks.update(project.bookmarkId, { title: newName });
    project.name = updated.title;
    await loadProjects(updated.id);
    });

  const statusDiv = document.createElement("div");
  statusDiv.textContent = `Status: ${emoji}`;
  statusDiv.className = "clickable";
  statusDiv.addEventListener("click", async () => {
    const select = document.createElement("select");
    Object.entries(PROJECT_STATUSES).forEach(([key, symbol]) => {
      const opt = new Option(
        `${symbol} ${key}`,
        key,
        PROJECT_STATUSES[DEFAULTS.statusKey],
        symbol === emoji
      );
      select.appendChild(opt);
    });

    select.addEventListener("change", async () => {
      await moveProjectToStatus(project, select.value);
      await loadProjects(project.id);
    });

    statusDiv.replaceWith(select);
    select.focus();
  });

  const noteEl = createEditableElement("p", note, "clickable", async (val) => {
      await saveProjectNote(project.id, val);
      await renderProjectDetails(project);
  });

  container.append(title, statusDiv, noteEl);

  for (const res of resources) {
    container.appendChild(await makeResourceBlock(res, project));
  }

  container.appendChild(makeResourceButton(project));
  container.appendChild(makeProjectDeleteIcon(project));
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
    makeEditable(title, resource.title, async (val) => {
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
    if (bm.url) container.appendChild(makeBookmarkDiv(bm));
  });

  deleteIcon.addEventListener("click", async () => {
    if (!confirm(`Delete the resource group "${resource.title}"?`)) return;
    await chrome.bookmarks.removeTree(resource.id);
    await renderProjectDetails(project);
  });

  return clone.firstElementChild;
}

function makeBookmarkDiv(bookmark) {
  const {
    clone, icon, link, urlText, editIcon, deleteIcon,
  } = fetchTemplateParts("bookmark-template", {
    icon: "i",
    link: ".bookmark-title",
    urlText: ".bookmark-url",
    editIcon: ".bookmark-edit-icon",
    deleteIcon: ".bookmark-delete-icon",
  });

  icon.className = getIconClass(bookmark.url);
  link.href = bookmark.url;
  link.textContent = bookmark.title;
  urlText.textContent = bookmark.url;

  editIcon.addEventListener("click", () => {
    makeEditable(link, bookmark.title, async (val) => {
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

function makeResourceButton(project) {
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

function getIconClass(url) {
  if (!url) return "fa fa-link";
  if (url.includes("docs.google.com/document")) return "fa fa-file-text";
  if (url.includes("docs.google.com/presentation")) return "fa fa-desktop";
  if (url.includes("g3doc.corp.google.com")) return "fa fa-book";
  if (url.includes("buganizer.corp.google.com")) return "fa fa-bug";
  return "fa fa-link";
}

function makeEditable(el, currentValue, onSave) {
  const input = document.createElement("input");
  input.type = "text";
  input.value = currentValue;
  input.className = "project-title-input";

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
    if (e.key === "Enter") input.blur();
    if (e.key === "Escape") revert();
  });

  el.replaceWith(input);
  input.focus();
}

function createEditableElement(tag, text, className, onSave) {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  el.addEventListener("click", () => makeEditable(el, text, onSave));
  return el;
}

function makeProjectDeleteIcon(project) {
  const icon = document.createElement("i");
  icon.title = "Delete this project";
  icon.className = "fa fa-trash-o project-delete-icon";

  icon.addEventListener("click", async () => {
    if (!confirm(`Delete project "${project.name}"?`)) return;
    await chrome.bookmarks.removeTree(project.bookmarkId);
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
  const refs = {};
  for (const [key, sel] of Object.entries(selectors)) {
    refs[key] = clone.querySelector(sel);
  }
  return { clone, ...refs };
}

function parseProjectName(name) {
  const regex = /^(\u{1F7E2}|\u{2714}\u{FE0F}|\u{1F4E6})\s*(.*?)\s*$/u;
  const match = name.match(regex);
  return match
    ? { status: match[1], name: match[2] }
    : { status: PROJECT_STATUSES.active, name };
}
