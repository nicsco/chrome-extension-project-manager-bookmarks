// panel.js
import { bookmarks, favicon, storage } from './chrome-api.js';
import { notes as notesApi } from './notes.js';

const PROJECTS_FOLDER_NAME = 'MyProjects';
const NEW_PROJECT_DEFAULTS = {
  name: 'New Project',
  note: 'Notes about the projects can be written here.\n\nMultiline-support is available.',
  resourceName: 'This is a resource block!',
};

let currentProject = null;
let showHiddenProjects = true;

document.addEventListener('DOMContentLoaded', async () => {
  await ensureFolder(PROJECTS_FOLDER_NAME);

  const result = await storage.get(['lastOpenedProjectId'], 'local');
  const lastId = result.lastOpenedProjectId;
  await loadProjects(lastId);

  document.getElementById('add-project').addEventListener('click', async () => {
    const newProject = await createNewProject();
    await loadProjects(newProject.id);
  });

  document.getElementById('toggle-hidden').addEventListener('click', () => {
    showHiddenProjects = !showHiddenProjects;
    loadProjects(currentProject?.id);
  });
});

async function ensureFolder(folderName) {
  const results = await bookmarks.search({ title: folderName });
  const existing = results.find((b) => !b.url);

  if (existing) return existing.id;

  const folder = await bookmarks.create({ title: folderName });
  if (!folder) throw new Error('Failed to create root folder');

  // Create default sections
  await bookmarks.create({ parentId: folder.id, title: 'active' });
  await bookmarks.create({ parentId: folder.id, title: 'archive' });

  return folder.id;
}

async function loadProjects(selectProjectId = null) {
  let projectSelected = false;
  const listContainer = document.getElementById('project-lists');
  listContainer.innerHTML = '';

  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME);
  const sections = await bookmarks.getChildren(rootId);

  const validSections = [];
  const otherItems = [];

  for (const section of sections) {
    if (section.url) {
      otherItems.push(section);
      continue;
    }

    if (['active', 'archive'].includes(section.title)) {
      validSections.push(section);
    } else {
      otherItems.push(section);
    }
  }

  // Render active & archive sections
  for (const section of validSections) {
    const sectionBlock = document.createElement('div');
    sectionBlock.className = 'project-section';

    const heading = document.createElement('h3');
    heading.textContent = section.title;
    heading.className = 'section-title';
    sectionBlock.appendChild(heading);

    const list = document.createElement('ul');
    list.className = 'project-list';
    sectionBlock.appendChild(list);

    const projects = await bookmarks.getChildren(section.id);
    const visibleProjects = projects.filter((p) => showHiddenProjects);

    for (const project of visibleProjects) {
      const li = document.createElement('li');
      li.textContent = project.title;
      li.dataset.projectId = project.id;

      li.addEventListener('click', async () => {
        currentProject = {
          id: project.id,
          bookmarkId: project.id,
          name: project.title,
        };
        await renderProjectDetails(currentProject);
      });

      list.appendChild(li);

      if (selectProjectId === project.id) {
        projectSelected = true;
        await renderProjectDetails({
          id: project.id,
          bookmarkId: project.id,
          name: project.title,
        });
      }
    }

    listContainer.appendChild(sectionBlock);
  }

  // Fallback if no selected project was found
  if (!projectSelected) {
    for (const section of validSections) {
      const projects = await bookmarks.getChildren(section.id);
      const visibleProjects = projects.filter((p) => showHiddenProjects);
      if (visibleProjects.length > 0) {
        await renderProjectDetails({
          id: visibleProjects[0].id,
          bookmarkId: visibleProjects[0].id,
          name: visibleProjects[0].title,
        });
        break;
      }
    }
  }

  // Render "Other Items"
  if (otherItems.length > 0) {
    const otherBlock = document.createElement('div');
    otherBlock.className = 'project-section';

    const heading = document.createElement('h3');
    heading.textContent = 'Other Items';
    heading.className = 'section-title';
    otherBlock.appendChild(heading);

    const list = document.createElement('ul');
    list.className = 'project-list';
    otherBlock.appendChild(list);

    for (const item of otherItems) {
      const li = document.createElement('li');
      li.className = 'other-bookmark-item';

      const link = document.createElement('a');
      link.textContent = item.title || '(No title)';
      link.href = `chrome://bookmarks/?id=${item.id}`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';

      li.appendChild(link);
      list.appendChild(li);
    }

    listContainer.appendChild(otherBlock);
  }
}

async function createNewProject() {
  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME);

  const sections = await bookmarks.getChildren(rootId);
  let activeSection = sections.find((s) => s.title === 'active' && !s.url);

  if (!activeSection) {
    activeSection = await bookmarks.create({
      parentId: rootId,
      title: 'active',
    });
  }

  const title = NEW_PROJECT_DEFAULTS.name;
  const project = await bookmarks.create({ parentId: activeSection.id, title });
  await bookmarks.create({
    parentId: project.id,
    title: NEW_PROJECT_DEFAULTS.resourceName,
  });
  await notesApi.saveImmediate(project.id, NEW_PROJECT_DEFAULTS.note);
  return { id: project.id, bookmarkId: project.id, name: title };
}

async function bookmarkExists(bookmarkId) {
  try {
    const [bookmark] = await bookmarks.get(bookmarkId);
    return !!bookmark;
  } catch {
    return false;
  }
}

async function renderProjectDetails(project) {
  const exists = await bookmarkExists(project.bookmarkId);
  if (!exists) {
    console.warn(`Project with ID ${project.bookmarkId} no longer exists.`);
    await storage.remove('lastOpenedProjectId', 'local');
    return;
  }

  await storage.set({ lastOpenedProjectId: project.id }, 'local');

  const container = document.getElementById('project-details');
  container.innerHTML = '';

  const resources = await bookmarks.getChildren(project.bookmarkId);
  const note = await getProjectNote(project.id);

  const { clone, title, notes, resourcesEl, footer } = fetchTemplateParts(
    'project-details-template',
    {
      title: '.project-title',
      notes: '.project-notes',
      resourcesEl: '.project-resources',
      footer: '.project-footer',
    }
  );

  const titleEl = createInlineEditableElement(
    'h2',
    project.name,
    'project-title clickable',
    async (val) => {
      const newName = val.trim();
      const updated = await bookmarks.update(project.bookmarkId, {
        title: newName,
      });
      project.name = updated.title;
      await loadProjects(updated.id);
    }
  );
  title.replaceWith(titleEl);

  const noteEl = createInlineEditableElement(
    'div',
    note,
    'clickable project-note',
    async (val) => {
      notesApi.save(project.id, val);
      await renderProjectDetails(project);
    },
    { multiline: true }
  );
  notes.appendChild(noteEl);

  for (const res of resources) {
    const block = await makeResourceBlock(res, project);
    resourcesEl.appendChild(block);
  }

  resourcesEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    const afterElement = getDragAfterElement(resourcesEl, e.clientY);
    const dragging = document.querySelector('.dragging');
    if (!dragging) return;

    if (!afterElement) {
      resourcesEl.appendChild(dragging);
    } else {
      resourcesEl.insertBefore(dragging, afterElement);
    }
  });

  resourcesEl.addEventListener('drop', async () => {
    const dragging = document.querySelector('.dragging');
    if (!dragging) return;

    const draggedId = dragging.dataset.resourceId;
    const siblingIds = [...resourcesEl.children].map(
      (el) => el.dataset.resourceId
    );

    for (let i = 0; i < siblingIds.length; i++) {
      if (siblingIds[i] === draggedId) {
        await bookmarks.move(draggedId, { index: i });
      }
    }

    dragging.classList.remove('dragging');
  });

  footer.appendChild(createAddResourceButton(project));
  footer.appendChild(createDeleteProjectIcon(project));

  container.appendChild(clone);
}

async function makeResourceBlock(resource, project) {
  const { clone, title, addIcon, openIcon, deleteIcon, toggleIcon, container } =
    fetchTemplateParts('resource-template', {
      title: '.resource-title',
      addIcon: '.action-add-bookmark',
      openIcon: '.action-open-all',
      toggleIcon: '.action-toggle',
      deleteIcon: '.resource-delete-icon',
      container: '.resource-container',
    });

  title.textContent = resource.title;
  title.addEventListener('click', () =>
    enableInlineEditing(title, resource.title, async (val) => {
      await bookmarks.update(resource.id, { title: val });
      await renderProjectDetails(project);
    })
  );

  addIcon.addEventListener('click', async () => {
    const { url, title } = await getCurrentTab();
    await bookmarks.create({ parentId: resource.id, url, title });
    await renderProjectDetails(project);
  });

  openIcon.addEventListener('click', async () => {
    const bookmarksList = await bookmarks.getChildren(resource.id);
    const urls = bookmarksList.filter((bm) => bm.url).map((bm) => bm.url);
    if (urls.length) chrome.windows.create({ url: urls, focused: true });
  });

  toggleIcon.addEventListener('click', () => {
    container.classList.toggle('hidden');
    toggleIcon.classList.toggle('fa-compress');
    toggleIcon.classList.toggle('fa-expand');
  });

  const bookmarksList = await bookmarks.getChildren(resource.id);
  bookmarksList.forEach((bm) => {
    if (bm.url) container.appendChild(renderBookmarkItem(bm));
  });

  deleteIcon.addEventListener('click', async () => {
    if (!confirm(`Delete the resource group "${resource.title}"?`)) return;
    await bookmarks.removeTree(resource.id);
    await renderProjectDetails(project);
  });

  const resourceEl = clone.firstElementChild;
  resourceEl.draggable = true;
  resourceEl.dataset.resourceId = resource.id;

  resourceEl.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', resource.id);
    e.dataTransfer.effectAllowed = 'move';
    resourceEl.classList.add('dragging');
  });

  resourceEl.addEventListener('dragend', () => {
    resourceEl.classList.remove('dragging');
  });

  return clone.firstElementChild;
}

function renderBookmarkItem(bookmark) {
  const { clone, icon, link, urlText, editIcon, deleteIcon } =
    fetchTemplateParts('bookmark-template', {
      icon: '.bookmark-fallback-icon',
      link: '.bookmark-title',
      urlText: '.bookmark-url',
      editIcon: '.bookmark-edit-icon',
      deleteIcon: '.bookmark-delete-icon',
    });

  if (bookmark.url.startsWith('chrome://')) {
    icon.classList.remove('fa-link');
    icon.classList.add('fa-cog');
  } else {
    const f = document.createElement('img');
    f.src = favicon.get(bookmark.url);
    f.alt = 'favicon';
    f.className = 'bookmark-favicon';
    f.onload = () => {
      icon.replaceWith(f);
    };
  }

  link.href = bookmark.url;
  link.textContent = bookmark.title;
  urlText.textContent = bookmark.url;

  editIcon.addEventListener('click', () => {
    enableInlineEditing(link, bookmark.title, async (val) => {
      await bookmarks.update(bookmark.id, { title: val });
      await renderProjectDetails(currentProject);
    });
  });

  deleteIcon.addEventListener('click', async () => {
    if (!confirm(`Delete bookmark "${bookmark.title}"?`)) return;
    await bookmarks.remove(bookmark.id);
    await renderProjectDetails(currentProject);
  });

  return clone.firstElementChild;
}

function createAddResourceButton(project) {
  const block = document.createElement('div');
  block.className = 'add-resource-block';
  block.innerHTML = `<i class="fa fa-plus"></i><span>Add Resource</span>`;

  block.addEventListener('click', async () => {
    if (!project?.bookmarkId) return;
    await bookmarks.create({
      parentId: project.bookmarkId,
      title: 'New Resource',
    });
    await renderProjectDetails(project);
  });

  return block;
}

function createDeleteProjectIcon(project) {
  const icon = document.createElement('i');
  icon.title = 'Delete this project';
  icon.className = 'fa fa-trash-o project-delete-icon';

  icon.addEventListener('click', async () => {
    if (!confirm(`Delete project "${project.name}"?`)) return;

    try {
      await bookmarks.removeTree(project.bookmarkId);
      await storage.remove(project.bookmarkId, 'sync');
    } catch (error) {
      console.warn(
        `Failed to delete project "${project.name}" with ID ${project.bookmarkId}:`,
        error
      );
    }

    currentProject = null;
    document.getElementById('project-details').innerHTML = '';
    loadProjects();
  });

  return icon;
}

function enableInlineEditing(el, currentValue, onSave, options = {}) {
  const { multiline = false, className = 'project-title-input' } = options;

  const input = multiline
    ? document.createElement('textarea')
    : document.createElement('input');
  if (!multiline) input.type = 'text';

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

  input.addEventListener('blur', finishEdit);
  input.addEventListener('keydown', (e) => {
    if (!multiline && e.key === 'Enter') input.blur();
    if (e.key === 'Escape') revert();
  });

  el.replaceWith(input);
  input.focus();
}

function createInlineEditableElement(
  tag,
  text,
  className,
  onSave,
  options = {}
) {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  el.style.whiteSpace = 'pre-wrap';
  el.addEventListener('click', () =>
    enableInlineEditing(el, text, onSave, options)
  );
  return el;
}

function getCurrentTab() {
  return new Promise((resolve) =>
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) =>
      resolve({ url: tab.url, title: tab.title })
    )
  );
}

function fetchTemplateParts(templateId, selectors = {}) {
  const template = document.getElementById(templateId);
  if (!template) throw new Error(`Template #${templateId} not found`);
  const clone = template.content.cloneNode(true);
  const parts = {};
  for (const [key, selector] of Object.entries(selectors)) {
    const el = clone.querySelector(selector);
    if (!el)
      console.warn(
        `Selector "${selector}" not found in template "${templateId}"`
      );
    parts[key] = el;
  }
  return { clone, ...parts };
}

async function getProjectNote(id) {
  const result = await storage.get([id]);
  return result[id]?.note || '';
}

function getDragAfterElement(container, y) {
  const draggableElements = [
    ...container.querySelectorAll('[draggable]:not(.dragging)'),
  ];

  return draggableElements.reduce(
    (closest, child) => {
      const box = child.getBoundingClientRect();
      const offset = y - box.top - box.height / 2;
      if (offset < 0 && offset > closest.offset) {
        return { offset, element: child };
      } else {
        return closest;
      }
    },
    { offset: Number.NEGATIVE_INFINITY }
  ).element;
}

function createSection(name) {
  console.log(`createSection(${name}) - stub`);
  // Future: bookmarks.create({ parentId: rootId, title: name });
}

function renameSection(id, newName) {
  console.log(`renameSection(${id}, ${newName}) - stub`);
  // Future: bookmarks.update(id, { title: newName });
}

function deleteSection(id) {
  console.log(`deleteSection(${id}) - stub`);
  // Future: bookmarks.removeTree(id);
}
