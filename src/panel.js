const PROJECTS_FOLDER_NAME = "MyProjects";
const PROJECT_STATUSES = {
  active: "🟢",
  completed: "✔️",
  archived: "📦",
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

// Ensure the folder exists, creating it if necessary
async function ensureFolder(folderName) {
  return new Promise((resolve, reject) => {
    chrome.bookmarks.search({ title: folderName }, (results) => {
      if (results.length > 0) {
        // Folder already exists, return its ID
        resolve(results[0].id);
      } else {
        // Folder doesn't exist, create it
        chrome.bookmarks.create({ title: folderName }, (newFolder) => {
          if (newFolder) {
            resolve(newFolder.id);
          } else {
            reject(new Error("Failed to create folder"));
          }
        });
      }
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

  // Filter projects based on showHiddenProjects
  const visibleProjects = projects.filter((project) => {
    const statusEmoji = extractStatusFromName(project.title);
    return showHiddenProjects || statusEmoji === PROJECT_STATUSES.active;
  });

  // Create a single list to contain all projects
  const listElement = document.createElement("ul");
  listElement.className = "project-list";
  listContainer.appendChild(listElement);

  visibleProjects.forEach((project) => {
    const { status: statusEmoji, name: titleNoEmoji } = parseProjectName(project.title);
    const status = Object.keys(PROJECT_STATUSES).find(
      (key) => PROJECT_STATUSES[key] === statusEmoji
    ) || "active"; // Default to active

    const li = document.createElement("li");
    li.className = `project-${status}`;
    li.textContent = project.title;
    li.dataset.projectId = project.id;
    li.dataset.bookmarkId = project.id;

    li.addEventListener("click", async () => {
      currentProject = {
        id: project.id,
        bookmarkId: project.id,
        name: project.title,
        status,
      };
      await renderProjectDetails(currentProject);
    });

    listElement.appendChild(li);

    if (selectProjectId && project.id === selectProjectId) {
      currentProject = {
        id: project.id,
        bookmarkId: project.id,
        name: project.title,
        status,
      };
      renderProjectDetails(currentProject);
    }
  });
}

// Extract status from the project name
function extractStatusFromName(name) {
  const statusEmoji = Object.values(PROJECT_STATUSES).find((emoji) => name.includes(emoji));
  return statusEmoji || PROJECT_STATUSES.active; // Default to "active" if no status found
}

// Create a new project inside the "MyProjects" folder
async function createNewProject() {
  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME);

  return new Promise((resolve) => {
    const projectName = `${PROJECT_STATUSES.active} ${DEFAULT_PROJECT_NAME}`;  // Default status is "active" with 🟢 emoji
    chrome.bookmarks.create({ parentId: rootId, title: projectName }, async (project) => {
      await chrome.bookmarks.create({
        parentId: project.id,
        title: DEFAULT_RESOURCE_NAME,
      });
      await saveProjectNote(project.id, DEFAULT_NOTE);
      resolve({
        id: project.id,
        bookmarkId: project.id,
        name: projectName,
      });
    });
  });
}

// Render project details
async function renderProjectDetails(project) {
  const container = document.getElementById("project-details");
  container.innerHTML = "";

  const resources = await new Promise((resolve) =>
    chrome.bookmarks.getChildren(project.bookmarkId, resolve)
  );
  const note = await getProjectNote(project.id);

  const title = document.createElement("h2");
  const { status: statusEmoji, name: titleNoEmoji } = parseProjectName(project.name);
  title.textContent = titleNoEmoji;
  title.className = "clickable";
  title.addEventListener("click", () => {
    makeEditable(title, titleNoEmoji, async (val) => {
      const newProjectName = `${statusEmoji} ${val.trim()}`;
      await chrome.bookmarks.update(project.bookmarkId, { title: newProjectName });
      project.name = newProjectName;
      loadProjects(project.id);
    });
  });
  container.appendChild(title);

  const statusDiv = document.createElement("div");
  statusDiv.textContent = `Status: ${statusEmoji}`; // Display emoji directly
  statusDiv.className = "clickable";
  statusDiv.addEventListener("click", async () => {
    const select = document.createElement("select");
    Object.keys(PROJECT_STATUSES).forEach((status) => {
      const opt = document.createElement("option");
      opt.value = status;
      opt.textContent = `${PROJECT_STATUSES[status]} ${status}`;
      if (statusEmoji === PROJECT_STATUSES[status]) opt.selected = true;
      select.appendChild(opt);
    });

    select.addEventListener("change", async () => {
      await moveProjectToStatus(project, select.value);
      await loadProjects(project.id);
    });

    statusDiv.replaceWith(select);
    select.focus();
  });
  container.appendChild(statusDiv);

  const noteEl = document.createElement("p");
  noteEl.textContent = note || "";
  noteEl.className = "clickable";
  noteEl.addEventListener("click", () =>
    makeEditable(noteEl, note, async (val) => {
      await saveProjectNote(project.id, val);
      await renderProjectDetails(project);
    })
  );
  container.appendChild(noteEl);

  for (const res of resources) {
    const resourceBlock = await makeResourceBlock(res, project);
    container.appendChild(resourceBlock);
  }

  container.appendChild(makeResourceButton(project));
  container.appendChild(makeProjectDeleteIcon(project));
}

// Move project between status folders
async function moveProjectToStatus(project, newStatus) {
  const newStatusEmoji = PROJECT_STATUSES[newStatus] || PROJECT_STATUSES.active;
  const { status: oldStatus, name: titleNoEmoji } = parseProjectName(project.name);
  const newProjectName = `${newStatusEmoji} ${titleNoEmoji}`
  await chrome.bookmarks.update(project.bookmarkId, { title: newProjectName });
}

// Save project note
function saveProjectNote(id, note) {
  return new Promise((resolve) =>
    chrome.storage.sync.set({ [id]: { note } }, resolve)
  );
}

// Get project note
function getProjectNote(id) {
  return new Promise((resolve) => {
    chrome.storage.sync.get([id], (result) => {
      resolve(result[id]?.note || "");
    });
  });
}

// Create a resource block
async function makeResourceBlock(resource, project) {
  const {
    clone,
    title,
    addIcon,
    openIcon,
    deleteIcon,
    container,
  } = fetchTemplateParts("resource-template", {
    title: ".resource-title",
    addIcon: ".fa-star-o",
    openIcon: ".fa-external-link",
    deleteIcon: ".resource-delete-icon",
    container: ".resource-container",
  });

  title.textContent = resource.title;
  title.addEventListener("click", () => {
    makeEditable(title, resource.title, async (val) => {
      await chrome.bookmarks.update(resource.id, { title: val });
      await renderProjectDetails(project);
    });
  });

  addIcon.addEventListener("click", async () => {
    const { url, title } = await getCurrentTab();
    await chrome.bookmarks.create({
      parentId: resource.id,
      url,
      title,
    });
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
    const confirmed = confirm(
      `Are you sure you want to delete the resource group "${resource.title}"?`
    );
    if (!confirmed) return;
    await chrome.bookmarks.removeTree(resource.id);
    await renderProjectDetails(project);
  });

  return clone.firstElementChild;
}

// Create a bookmark div
function makeBookmarkDiv(bookmark) {
  const { clone, icon, link, urlText, editIcon, deleteIcon } = fetchTemplateParts(
    "bookmark-template",
    {
      icon: "i",
      link: ".bookmark-title",
      urlText: ".bookmark-url",
      editIcon: ".bookmark-edit-icon",
      deleteIcon: ".bookmark-delete-icon",
    }
  );

  icon.className = getIconClass(bookmark.url);
  link.href = bookmark.url;
  link.textContent = bookmark.title;
  urlText.textContent = bookmark.url;

  editIcon.addEventListener("click", () => {
    makeEditable(link, bookmark.title, async (newVal) => {
      await chrome.bookmarks.update(bookmark.id, { title: newVal });
      renderProjectDetails(currentProject);
    });
  });

  deleteIcon.addEventListener("click", async () => {
    const confirmed = confirm(`Delete bookmark "${bookmark.title}"?`);
    if (!confirmed) return;
    await chrome.bookmarks.remove(bookmark.id);
    renderProjectDetails(currentProject);
  });

  return clone.firstElementChild;
}

// Button to add resources to a project
function makeResourceButton(project) {
  const addResourceBlock = document.createElement("div");
  addResourceBlock.className = "add-resource-block";

  const icon = document.createElement("i");
  icon.className = "fa fa-plus";

  const label = document.createElement("span");
  label.textContent = "Add Resource";

  addResourceBlock.appendChild(icon);
  addResourceBlock.appendChild(label);

  addResourceBlock.addEventListener("click", async () => {
    if (!project?.bookmarkId) return;
    await chrome.bookmarks.create({
      parentId: project.bookmarkId,
      title: "New Resource",
    });
    await renderProjectDetails(project);
  });

  return addResourceBlock;
}

// Get icon class based on URL
function getIconClass(url) {
  if (!url) return "fa fa-link";
  if (url.includes("docs.google.com/document")) return "fa fa-file-text";
  if (url.includes("docs.google.com/presentation")) return "fa fa-desktop";
  if (url.includes("g3doc.corp.google.com")) return "fa fa-book";
  if (url.includes("buganizer.corp.google.com")) return "fa fa-bug";
  return "fa fa-link";
}

// Function to handle title edits and save changes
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

// Open all bookmarks in a resource
function makeResourceIconOpenAll(resource) {
  const icon = document.createElement("i");
  icon.title = "Open all bookmarks";
  icon.className = "fa fa-external-link open-all-btn";
  icon.addEventListener("click", () => {
    chrome.bookmarks.getChildren(resource.id, (bookmarks) => {
      const urls = bookmarks.filter((bm) => bm.url).map((bm) => bm.url);
      if (urls.length) {
        chrome.windows.create({ url: urls, focused: true });
      }
    });
  });
  return icon;
}

// Add bookmark to resource
function makeResourceIconAddBookmark(resource, project) {
  const icon = document.createElement("i");
  icon.title = "Add current page as bookmark";
  icon.className = "fa fa-star-o open-all-btn";
  icon.addEventListener("click", async () => {
    const { url, title } = await getCurrentTab();
    await chrome.bookmarks.create({
      parentId: resource.id,
      url,
      title,
    });
    await renderProjectDetails(project);
  });
  return icon;
}

// Create a delete icon for the resource
function makeResourceIconDeleteResource(resource, project) {
  const icon = document.createElement("i");
  icon.title = "Delete this resource";
  icon.className = "fa fa-trash-o resource-delete-icon";
  icon.addEventListener("click", async () => {
    const confirmed = confirm(
      `Are you sure you want to delete the resource group "${resource.title}"?`
    );
    if (!confirmed) return;

    await chrome.bookmarks.removeTree(resource.id);
    await renderProjectDetails(project);
  });
  return icon;
}

// Get current tab URL and title
function getCurrentTab() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      resolve({ url: tabs[0].url, title: tabs[0].title });
    });
  });
}

// Create delete icon for project
function makeProjectDeleteIcon(project) {
  const icon = document.createElement("i");
  icon.title = "Delete this project";
  icon.className = "fa fa-trash-o project-delete-icon";

  icon.addEventListener("click", async () => {
    const confirmed = confirm(
      `Are you sure you want to delete the project "${project.name}"?`
    );
    if (!confirmed) return;

    await chrome.bookmarks.removeTree(project.bookmarkId);
    await loadProjects();
    const container = document.getElementById("project-details");
    container.innerHTML = "";
    currentProject = null;
  });

  return icon;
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
  const statusRegex = /^(\u{1F7E2}|\u{2714}\u{FE0F}|\u{1F4E6})\s*(.*?)\s*$/u;
  const match = name.match(statusRegex);
  if (match) {
    return {
      status: match[1],  // 🟢, ✔️, 📦
      name: match[2]     // project name without status
    };
  } else {
    // Default to active if no status found
    return {
      status: "🟢",
      name: name
    };
  }
}
