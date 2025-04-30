const PROJECTS_FOLDER_NAME = "MyProjects";
const PROJECT_STATUSES = ["active", "completed", "paused", "abandoned"];
const DEFAULT_PROJECT_NAME = "New Project";
const DEFAULT_NOTE = "default note";
const DEFAULT_RESOURCE_NAME = "Resource";

let currentProject = null;
let showHiddenProjects = true;

document.addEventListener("DOMContentLoaded", async () => {
  await ensureStatusFoldersExist();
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

// Ensure main folder and status subfolders exist
async function ensureStatusFoldersExist() {
  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME);

  const children = await new Promise((resolve) =>
    chrome.bookmarks.getChildren(rootId, resolve)
  );
  const existingFolders = children.map((c) => c.title);

  for (const status of PROJECT_STATUSES) {
    if (!existingFolders.includes(status)) {
      await new Promise((resolve) => {
        chrome.bookmarks.create({ parentId: rootId, title: status }, resolve);
      });
    }
  }
}

// Create a folder if not existing, and return its ID
function ensureFolder(name, parentId = null) {
  return new Promise((resolve) => {
    chrome.bookmarks.search({ title: name }, (results) => {
      const folder = results.find((b) => b.title === name && !b.url);
      if (folder) resolve(folder.id);
      else {
        chrome.bookmarks.create({ parentId, title: name }, (newFolder) => {
          resolve(newFolder.id);
        });
      }
    });
  });
}

// Load all projects grouped by statuses
async function loadProjects(selectProjectId = null) {
  const listContainer = document.getElementById("project-lists");
  listContainer.innerHTML = "";

  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME);
  const statusFolders = await new Promise((resolve) =>
    chrome.bookmarks.getChildren(rootId, resolve)
  );

  // Determine which statuses to render based on showHiddenProjects
  const STATUSES_TO_RENDER = showHiddenProjects ? PROJECT_STATUSES : ["active"];

  // Create 4 lists for the statuses
  const statusLists = {};

  // For each status, create a corresponding list container
  STATUSES_TO_RENDER.forEach((status) => {
    const statusList = document.createElement("ul");
    statusList.className = `project-list`;
    statusList.id = `project-list-${status}`;
    statusList.dataset.status = status;
    const header = document.createElement("h3");
    header.textContent = status.charAt(0).toUpperCase() + status.slice(1); // Capitalize the first letter of the status
    statusList.appendChild(header);
    listContainer.appendChild(statusList);

    // Initialize statusLists for drag-and-drop
    statusLists[status] = statusList;
  });

  // Loop through each status folder
  for (const statusFolder of statusFolders) {
    if (!STATUSES_TO_RENDER.includes(statusFolder.title)) continue;

    const projects = await new Promise((resolve) =>
      chrome.bookmarks.getChildren(statusFolder.id, resolve)
    );

    // Loop through the projects in each status folder
    for (const project of projects) {
      if (!project.url) {
        // Create a list item for each project
        const li = document.createElement("li");
        li.className = `project-${statusFolder.title}`;
        li.textContent = project.title;
        li.dataset.projectId = project.id;
        li.dataset.bookmarkId = project.id;

        li.addEventListener("click", async () => {
          currentProject = {
            id: project.id,
            bookmarkId: project.id,
            name: project.title,
            status: statusFolder.title,
          };
          await renderProjectDetails(currentProject);
        });

        // Add project to its corresponding status list
        statusLists[statusFolder.title].appendChild(li);

        // Auto-select the project if it's the one being opened
        if (selectProjectId && project.id === selectProjectId) {
          currentProject = {
            id: project.id,
            bookmarkId: project.id,
            name: project.title,
            status: statusFolder.title,
          };
          await renderProjectDetails(currentProject);
        }
      }
    }
  }
}

// Create a new project inside 'active' status folder
async function createNewProject() {
  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME);
  const activeFolder = (
    await new Promise((resolve) =>
      chrome.bookmarks.getChildren(rootId, resolve)
    )
  ).find((f) => f.title === "active");

  return new Promise((resolve) => {
    chrome.bookmarks.create(
      { parentId: activeFolder.id, title: DEFAULT_PROJECT_NAME },
      async (projectFolder) => {
        await chrome.bookmarks.create({
          parentId: projectFolder.id,
          title: DEFAULT_RESOURCE_NAME,
        });
        await saveProjectNote(projectFolder.id, DEFAULT_NOTE);
        resolve({
          id: projectFolder.id,
          bookmarkId: projectFolder.id,
          name: DEFAULT_PROJECT_NAME,
        });
      }
    );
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
  title.textContent = project.name;
  title.className = "clickable";
  title.addEventListener("click", () =>
    makeEditable(title, project.name, async (val) => {
      await chrome.bookmarks.update(project.bookmarkId, { title: val });
      project.name = val;
      loadProjects(project.id);
    })
  );
  container.appendChild(title);

  const statusDiv = document.createElement("div");
  statusDiv.textContent = `Status: ${project.status}`;
  statusDiv.className = "clickable";
  statusDiv.addEventListener("click", async () => {
    const select = document.createElement("select");
    PROJECT_STATUSES.forEach((s) => {
      const opt = document.createElement("option");
      opt.value = s;
      opt.textContent = s;
      if (s === project.status) opt.selected = true;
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
  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME);
  const statusFolders = await new Promise((resolve) =>
    chrome.bookmarks.getChildren(rootId, resolve)
  );
  const newStatusFolder = statusFolders.find((f) => f.title === newStatus);

  if (!newStatusFolder)
    throw new Error(`Status folder "${newStatus}" not found`);

  await chrome.bookmarks.move(project.bookmarkId, {
    parentId: newStatusFolder.id,
  });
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
  const resourceBlock = document.createElement("div");
  resourceBlock.className = "resource";

  const header = document.createElement("div");
  header.className = "resource-header";

  const resourceTitle = document.createElement("h3");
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
  bookmarksContainer.className = "resource-container";

  bookmarks.forEach((bm) => {
    const bookmarkDiv = makeBookmarkDiv(bm);
    bookmarksContainer.appendChild(bookmarkDiv);
  });

  header.appendChild(makeResourceIconAddBookmark(resource, project));
  header.appendChild(makeResourceIconOpenAll(resource));

  const deleteContainer = document.createElement("div");
  deleteContainer.className = "resource-footer";
  deleteContainer.appendChild(
    makeResourceIconDeleteResource(resource, project)
  );

  resourceBlock.appendChild(header);
  resourceBlock.appendChild(bookmarksContainer);
  resourceBlock.appendChild(deleteContainer);
  return resourceBlock;
}

// Create a bookmark div
function makeBookmarkDiv(bookmark) {
  const bookmarkDiv = document.createElement("div");
  bookmarkDiv.className = "bookmark-item";

  const icon = document.createElement("i");
  icon.className = getIconClass(bookmark.url);

  const textContainer = document.createElement("div");
  textContainer.className = "bookmark-text-container";

  const titleRow = document.createElement("div");
  titleRow.className = "bookmark-title-row";

  const link = document.createElement("a");
  link.href = bookmark.url;
  link.textContent = bookmark.title;
  link.target = "_blank";
  link.className = "bookmark-title";

  titleRow.appendChild(link);
  textContainer.appendChild(titleRow);

  const urlText = document.createElement("div");
  urlText.className = "bookmark-url";
  urlText.textContent = bookmark.url;
  textContainer.appendChild(urlText);

  const editIcon = document.createElement("i");
  editIcon.className = "fa fa-pencil bookmark-edit-icon";
  editIcon.title = "Rename bookmark";
  editIcon.addEventListener("click", () => {
    makeEditable(link, bookmark.title, async (newVal) => {
      await chrome.bookmarks.update(bookmark.id, { title: newVal });
      renderProjectDetails(currentProject);
    });
  });

  const deleteIcon = document.createElement("i");
  deleteIcon.className = "fa fa-trash-o bookmark-delete-icon";
  deleteIcon.title = "Delete bookmark";
  deleteIcon.addEventListener("click", async () => {
    const confirmed = confirm(`Delete bookmark "${bookmark.title}"?`);
    if (!confirmed) return;
    await chrome.bookmarks.remove(bookmark.id);
    renderProjectDetails(currentProject);
  });

  bookmarkDiv.appendChild(icon);
  bookmarkDiv.appendChild(textContainer);
  bookmarkDiv.appendChild(editIcon);
  bookmarkDiv.appendChild(deleteIcon);

  return bookmarkDiv;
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
