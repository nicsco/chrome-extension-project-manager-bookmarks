// panel.js

const PROJECTS_FOLDER_NAME = "MyProjects";
const DEFAULT_PROJECT_META = {
  status: "active",
  note: "default note",
};
const PROJECT_STATUSES = ["active", "completed", "paused", "abandoned"];

let currentProject = null;
let showHiddenProjects = true;

document.addEventListener("DOMContentLoaded", async () => {
  await ensureProjectsFolderExists();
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

function ensureProjectsFolderExists() {
  return new Promise((resolve) => {
    chrome.bookmarks.search({ title: PROJECTS_FOLDER_NAME }, (results) => {
      const folder = results.find(b => b.title === PROJECTS_FOLDER_NAME && !b.url);
      if (folder) resolve(folder.id);
      else {
        chrome.bookmarks.create({ title: PROJECTS_FOLDER_NAME }, (newFolder) => {
          resolve(newFolder.id);
        });
      }
    });
  });
}

function generateProjectId() {
  return Date.now();
}

function parseProjectName(fullName) {
  const match = fullName.match(/^(\d+)\s*-\s*(.+)$/);
  return match ? { id: match[1], name: match[2] } : null;
}

async function loadProjects(selectProjectId = null) {
  const list = document.getElementById("project-list");
  list.innerHTML = "";

  const results = await new Promise((resolve) => {
    chrome.bookmarks.search({ title: PROJECTS_FOLDER_NAME }, resolve);
  });

  const root = results.find(b => b.title === PROJECTS_FOLDER_NAME && !b.url);
  if (!root) return;

  const children = await new Promise((resolve) => {
    chrome.bookmarks.getChildren(root.id, resolve);
  });

  for (const child of children) {
    const parsed = parseProjectName(child.title);
    if (!parsed) continue;

    const meta = await getProjectMeta(parsed.id);
    if (!showHiddenProjects && (meta.status === "completed" || meta.status === "paused")) {
      continue;
    }

    const li = document.createElement("li");
    li.className = `project-${meta.status || 'active'}`;
    li.textContent = parsed.name;
    li.dataset.projectId = parsed.id;
    li.dataset.bookmarkId = child.id;

    li.addEventListener("click", async () => {
      currentProject = { id: parsed.id, bookmarkId: child.id, name: parsed.name };
      await renderProjectDetails(currentProject);
    });

    list.appendChild(li);

    if (parsed.id == selectProjectId) {
      currentProject = { id: parsed.id, bookmarkId: child.id, name: parsed.name };
      await renderProjectDetails(currentProject);
    }
  }
}

async function createNewProject() {
  const id = generateProjectId();
  const name = "New Project";
  const fullName = `${id} - ${name}`;
  const rootId = await ensureProjectsFolderExists();

  return new Promise((resolve) => {
    chrome.bookmarks.create({ parentId: rootId, title: fullName }, async (projectFolder) => {
      await chrome.bookmarks.create({ parentId: projectFolder.id, title: "Resource" });
      await saveProjectMeta(id, DEFAULT_PROJECT_META);
      resolve({ id, bookmarkId: projectFolder.id, name });
    });
  });
}

async function renderProjectDetails(project) {
  const container = document.getElementById("project-details");
  container.innerHTML = "";

  const resources = await new Promise((resolve) => {
    chrome.bookmarks.getChildren(project.bookmarkId, resolve);
  });

  const meta = await getProjectMeta(project.id);

  const title = document.createElement("h2");
  title.textContent = project.name;
  title.className = "clickable";
  title.addEventListener("click", () => makeEditable(title, project.name, async (val) => {
    const newTitle = `${project.id} - ${val}`;
    chrome.bookmarks.update(project.bookmarkId, { title: newTitle }, () => {
      project.name = val;
      loadProjects(project.id);
    });
  }));
  container.appendChild(title);

  const status = document.createElement("div");
  status.textContent = `Status: ${meta.status}`;
  status.className = "clickable";
  status.addEventListener("click", () => {
    const select = document.createElement("select");
    PROJECT_STATUSES.forEach(s => {
      const opt = document.createElement("option");
      opt.value = s;
      opt.textContent = s;
      if (s === meta.status) opt.selected = true;
      select.appendChild(opt);
    });
    select.addEventListener("change", async () => {
      meta.status = select.value;
      await saveProjectMeta(project.id, meta);
      loadProjects(project.id);
    });
    status.replaceWith(select);
    select.focus();
  });
  container.appendChild(status);

  const note = document.createElement("p");
  note.textContent = meta.note || "";
  note.className = "clickable";
  note.addEventListener("click", () =>
    makeEditable(note, meta.note, async (val) => {
      meta.note = val;
      await saveProjectMeta(project.id, meta);
      await renderProjectDetails(project);
    })
  );
  container.appendChild(note);

  for (const res of resources) {
    const resourceBlock = await makeResourceBlock(res, project);
    container.appendChild(resourceBlock);
  }

  container.appendChild(makeResourceButton(project));
  container.appendChild(makeProjectDeleteIcon(project));
}

async function makeResourceBlock(resource, project) {
  const resourceBlock = document.createElement("div");
  resourceBlock.className = "resource";

  const header = document.createElement("div");
  header.className = "resource-header";

  const resourceTitle = document.createElement("h4");
  resourceTitle.textContent = resource.title;
  resourceTitle.className = "clickable";
  resourceTitle.addEventListener("click", () =>
    makeEditable(resourceTitle, resource.title, async (val) => {
      await chrome.bookmarks.update(resource.id, { title: val });
      await renderProjectDetails(project);
    })
  );
  header.appendChild(resourceTitle);

  const bookmarks = await new Promise((resolve) => {
    chrome.bookmarks.getChildren(resource.id, resolve);
  });

  const bookmarksContainer = document.createElement("div");
  bookmarksContainer.className = "bookmarks-container";

  bookmarks.forEach((bm) => {
    const bookmarkDiv = makeBookmarkDiv(bm);
    bookmarksContainer.appendChild(bookmarkDiv);
  });

  header.appendChild(makeResourceIconAddBookmark(resource, project))
  header.appendChild(makeResourceIconOpenAll(resource));

  const deleteContainer = document.createElement("div");
  deleteContainer.className = "resource-delete-container";
  deleteContainer.appendChild(makeResourceIconDeleteResource(resource, project));

  resourceBlock.appendChild(header);
  resourceBlock.appendChild(bookmarksContainer);
  resourceBlock.appendChild(deleteContainer);
  return resourceBlock;
}

function makeBookmarkDiv(bookmark) {
  const bookmarkDiv = document.createElement("div");
  bookmarkDiv.className = "bookmark-item";

  const icon = document.createElement("i");
  icon.className = getIconClass(bookmark.url);

  const link = document.createElement("a");
  link.href = bookmark.url;
  link.textContent = bookmark.title;
  link.target = "_blank";

  bookmarkDiv.appendChild(icon);
  bookmarkDiv.appendChild(link);

  return bookmarkDiv;
}

function makeResourceButton(project) {
  const addResourceBlock = document.createElement('div');
  addResourceBlock.className = 'add-resource-block';

  const icon = document.createElement('i');
  icon.className = 'fa fa-plus';

  const label = document.createElement('span');
  label.textContent = 'Add Resource';

  addResourceBlock.appendChild(icon);
  addResourceBlock.appendChild(label);

  addResourceBlock.addEventListener('click', async () => {
    if (!project?.bookmarkId) return;
    await chrome.bookmarks.create({
      parentId: project.bookmarkId,
      title: 'New Resource'
    });
    await renderProjectDetails(project);
  });

  return addResourceBlock;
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

  input.addEventListener("blur", () => {
    const val = input.value.trim();
    if (val && val !== currentValue) {
      onSave(val);
    } else {
      el.textContent = currentValue;
      input.replaceWith(el);
    }
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") input.blur();
    if (e.key === "Escape") {
      el.textContent = currentValue;
      input.replaceWith(el);
    }
  });

  el.replaceWith(input);
  input.focus();
}

function getProjectMeta(id) {
  return new Promise((resolve) => {
    chrome.storage.sync.get([id], (result) => {
      resolve(result[id] || { status: "active", note: "" });
    });
  });
}

function saveProjectMeta(id, data) {
  return new Promise((resolve) => {
    chrome.storage.sync.set({ [id]: data }, resolve);
  });
}

function makeResourceIconOpenAll(resource) {
  const icon = document.createElement("i");
  icon.title = "Open all bookmarks";
  icon.className = "fa fa-external-link open-all-btn";
  icon.addEventListener("click", () => {
    chrome.bookmarks.getChildren(resource.id, (bookmarks) => {
      const urls = bookmarks.filter(bm => bm.url).map(bm => bm.url);
      if (urls.length) {
        chrome.windows.create({ url: urls, focused: true });
      }
    });
  });
  return icon;
}

function makeResourceIconAddBookmark(resource, project) {
  const icon = document.createElement("i");
  icon.title = "Add current page as bookmark";
  icon.className = "fa fa-star-o open-all-btn";
  icon.addEventListener("click", () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (tab && tab.url && tab.title) {
        chrome.bookmarks.create({
          parentId: resource.id,
          title: tab.title,
          url: tab.url
        }, () => {
          renderProjectDetails(project);
        });
      }
    });
  });
  return icon;
}

function makeResourceIconDeleteResource(resource, project) {
  const icon = document.createElement("i");
  icon.title = "Delete this resource";
  icon.className = "fa fa-trash-o resource-delete-icon";
  icon.addEventListener("click", async () => {
    const confirmed = confirm(`Are you sure you want to delete the resource group "${resource.title}"?`);
    if (!confirmed) return;

    await chrome.bookmarks.removeTree(resource.id);
    await renderProjectDetails(project);
  });
  return icon;
}

function makeProjectDeleteIcon(project) {
  const icon = document.createElement("i");
  icon.title = "Delete this project";
  icon.className = "fa fa-trash-o project-delete-icon";

  icon.addEventListener("click", async () => {
    const confirmed = confirm(`Are you sure you want to delete the project "${project.name}"?`);
    if (!confirmed) return;

    await chrome.bookmarks.removeTree(project.bookmarkId);
    await loadProjects();
    const container = document.getElementById("project-details");
    container.innerHTML = "";
    currentProject = null;
  });

  return icon;
}
