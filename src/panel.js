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

// Ensure the Projects folder exists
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

// Generate a unique ID for a project
function generateProjectId() {
  return Date.now(); // Could be replaced with UUID if needed
}

// Parse name: "<id> - <name>"
function parseProjectName(fullName) {
  const match = fullName.match(/^(\d+)\s*-\s*(.+)$/);
  return match ? { id: match[1], name: match[2] } : null;
}

async function loadProjects(selectProjectId = null) {
  const list = document.getElementById("project-list");
  list.innerHTML = "";

  chrome.bookmarks.search({ title: PROJECTS_FOLDER_NAME }, async (results) => {
    const root = results.find(b => b.title === PROJECTS_FOLDER_NAME && !b.url);
    if (!root) return;

    chrome.bookmarks.getChildren(root.id, async (children) => {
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

        li.addEventListener("click", () => {
          currentProject = { id: parsed.id, bookmarkId: child.id, name: parsed.name };
          renderProjectDetails(currentProject);
        });

        list.appendChild(li);

        if (parsed.id == selectProjectId) {
          currentProject = { id: parsed.id, bookmarkId: child.id, name: parsed.name };
          renderProjectDetails(currentProject);
        }
      }
    });
  });
}

async function createNewProject() {
  const id = generateProjectId();
  const name = "New Project";
  const fullName = `${id} - ${name}`;

  const rootId = await ensureProjectsFolderExists();

  return new Promise((resolve) => {
    chrome.bookmarks.create({ parentId: rootId, title: fullName }, async (projectFolder) => {
      const resource = await chrome.bookmarks.create({ parentId: projectFolder.id, title: "Resource" });
      await saveProjectMeta(id, DEFAULT_PROJECT_META);
      resolve({ id, bookmarkId: projectFolder.id, name });
    });
  });
}

function renderProjectDetails(project) {
  const container = document.getElementById("project-details");
  container.innerHTML = "";

  chrome.bookmarks.getChildren(project.bookmarkId, async (resources) => {
    const meta = await getProjectMeta(project.id);

    // Title (click to edit)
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

    // Status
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

    // Note
    const note = document.createElement("p");
    note.textContent = meta.note || "";
    note.className = "clickable";
    note.addEventListener("click", () =>
      makeEditable(note, meta.note, async (val) => {
        meta.note = val;
        await saveProjectMeta(project.id, meta);
        renderProjectDetails(project);
      })
    );
    container.appendChild(note);

    // Resources
    resources.forEach((res) => {
      const resourceBlock = document.createElement("div");
      resourceBlock.className = "resource";

      const header = document.createElement("h4");
      header.textContent = res.title;
      header.className = "clickable";

      header.addEventListener("click", () =>
        makeEditable(header, res.title, async (val) => {
          chrome.bookmarks.update(res.id, { title: val }, () => renderProjectDetails(project));
        })
      );

      resourceBlock.appendChild(header);

      chrome.bookmarks.getChildren(res.id, (bookmarks) => {

        const bookmarksContainer = document.createElement("div");
        bookmarksContainer.className = "bookmarks-container";

        bookmarks.forEach((bm) => {
          const bookmarkDiv = document.createElement("div");
          bookmarkDiv.className = "bookmark-item";

          // Create the icon element
          const icon = document.createElement("i");
          icon.className = getIconClass(bm.url);

          // Create the link
          const link = document.createElement("a");
          link.href = bm.url;
          link.textContent = bm.title;
          link.target = "_blank";

          // Append icon and link to the container
          bookmarkDiv.appendChild(icon);
          bookmarkDiv.appendChild(link);
          bookmarksContainer.appendChild(bookmarkDiv);
        });

        const openAllBtn = document.createElement('button');
        openAllBtn.textContent = 'Open All';
        openAllBtn.className = 'open-all-btn';
        openAllBtn.addEventListener('click', () => {
          const urls = bookmarks
            .filter(bm => bm.url)
            .map(bm => bm.url);

          if (urls.length > 0) {
            chrome.windows.create({ url: urls, focused: true });
          }
        });
        resourceBlock.appendChild(openAllBtn);

        resourceBlock.appendChild(bookmarksContainer);
      });

      container.appendChild(resourceBlock);
    });
    container.appendChild(makeResourceButton(project));
  });
}

function makeResourceButton(project) {
  const addResourceBlock = document.createElement('div');
  addResourceBlock.className = 'add-resource-block';

  const icon = document.createElement('i');
  icon.className = 'fa fa-plus'; // or fallback: icon.textContent = '+';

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
    renderProjectDetails(project);
  });

  return addResourceBlock;
}



function getIconClass(url) {
  if (!url) return "fa fa-link";

  if (url.includes("docs.google.com/document")) return "fa fa-file-text";
  if (url.includes("docs.google.com/presentation")) return "fa fa-desktop";
  if (url.includes("g3doc.corp.google.com")) return "fa fa-book";
  if (url.includes("buganizer.corp.google.com")) return "fa fa-bug";

  return "fa fa-link"; // Default icon
}

// Helper to make an element editable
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

// Chrome storage helpers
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
