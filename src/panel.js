// panel.js
import { bookmarks, favicon, storage } from './chrome-api.js'

const PROJECTS_FOLDER_NAME = 'MyProjects'
const PROJECT_STATUSES = {
  active: '🟢',
  completed: '✔️',
  archived: '📦'
}
const PROJECT_STATUSES_SELECT = Object.entries(PROJECT_STATUSES).reduce(
  (acc, [key, emoji]) => {
    acc[key] = `${emoji} ${key}`
    return acc
  },
  {}
)

const DEFAULTS = {
  projectName: 'New Project',
  statusKey: 'active',
  note: 'default note',
  resourceName: 'Resource'
}

let currentProject = null
let showHiddenProjects = true

document.addEventListener('DOMContentLoaded', async () => {
  await ensureFolder(PROJECTS_FOLDER_NAME)

  const result = await storage.get(['lastOpenedProjectId'], 'local')
  const lastId = result.lastOpenedProjectId
  await loadProjects(lastId)

  document.getElementById('add-project').addEventListener('click', async () => {
    const newProject = await createNewProject()
    await loadProjects(newProject.id)
  })

  document.getElementById('toggle-hidden').addEventListener('click', () => {
    showHiddenProjects = !showHiddenProjects
    loadProjects(currentProject?.id)
  })
})

async function ensureFolder(folderName) {
  const results = await bookmarks.search({ title: folderName })
  if (results.length) return results[0].id

  const folder = await bookmarks.create({ title: folderName })
  if (!folder) throw new Error('Failed to create folder')
  return folder.id
}

async function loadProjects(selectProjectId = null) {
  let projectSelected = false
  const renderProject = async project => {
    projectSelected = true
    const p = {
      id: project.id,
      bookmarkId: project.id,
      name: project.title
    }
    await renderProjectDetails(p)
  }

  const listContainer = document.getElementById('project-lists')
  listContainer.innerHTML = ''

  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME)
  const projects = await bookmarks.getChildren(rootId)

  const visibleProjects = projects.filter(
    project =>
      showHiddenProjects ||
      parseProjectName(project.title).status === PROJECT_STATUSES.active
  )

  const list = document.createElement('ul')
  list.className = 'project-list'
  listContainer.appendChild(list)

  for (const project of visibleProjects) {
    const { status: emoji } = parseProjectName(project.title)
    const statusKey =
      Object.keys(PROJECT_STATUSES).find(k => PROJECT_STATUSES[k] === emoji) ||
      'active'

    const li = document.createElement('li')
    li.className = `project-${statusKey}`
    li.textContent = project.title
    li.dataset.projectId = project.id

    li.addEventListener('click', async () => {
      currentProject = {
        id: project.id,
        bookmarkId: project.id,
        name: project.title
      }
      await renderProjectDetails(currentProject)
    })

    list.appendChild(li)

    if (selectProjectId === project.id) {
      await renderProject(project)
    }
  }

  if (!projectSelected && visibleProjects.length > 0) {
    await renderProject(visibleProjects[0])
  }
}

async function createNewProject() {
  const rootId = await ensureFolder(PROJECTS_FOLDER_NAME)
  const title = `${PROJECT_STATUSES.active} ${DEFAULTS.projectName}`
  const project = await bookmarks.create({ parentId: rootId, title })
  await bookmarks.create({ parentId: project.id, title: DEFAULTS.resourceName })
  await saveProjectNote(project.id, DEFAULTS.note)
  return { id: project.id, bookmarkId: project.id, name: title }
}

async function bookmarkExists(bookmarkId) {
  try {
    const [bookmark] = await bookmarks.get(bookmarkId)
    return !!bookmark
  } catch {
    return false
  }
}

async function renderProjectDetails(project) {
  const exists = await bookmarkExists(project.bookmarkId)
  if (!exists) {
    console.warn(`Project with ID ${project.bookmarkId} no longer exists.`)
    await storage.remove('lastOpenedProjectId', 'local')
    return
  }

  await storage.set({ lastOpenedProjectId: project.id }, 'local')

  const container = document.getElementById('project-details')
  container.innerHTML = ''

  const resources = await bookmarks.getChildren(project.bookmarkId)
  const note = await getProjectNote(project.id)
  const { status: emoji, name: cleanName } = parseProjectName(project.name)

  const { clone, title, status, notes, resourcesEl, footer } =
    fetchTemplateParts('project-details-template', {
      title: '.project-title',
      status: '.project-status',
      notes: '.project-notes',
      resourcesEl: '.project-resources',
      footer: '.project-footer'
    })

  const titleEl = createInlineEditableElement(
    'h2',
    cleanName,
    'project-title clickable',
    async val => {
      const newName = `${emoji} ${val.trim()}`
      const updated = await bookmarks.update(project.bookmarkId, {
        title: newName
      })
      project.name = updated.title
      await loadProjects(updated.id)
    }
  )
  title.replaceWith(titleEl)

  const statusEl = createStatusEl(project, emoji)
  status.replaceWith(statusEl)

  const noteEl = createInlineEditableElement(
    'div',
    note,
    'clickable project-note',
    async val => {
      await saveProjectNote(project.id, val)
      await renderProjectDetails(project)
    },
    { multiline: true }
  )
  notes.appendChild(noteEl)

  for (const res of resources) {
    const block = await makeResourceBlock(res, project)
    resourcesEl.appendChild(block)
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
    const siblingIds = [...resourcesEl.children].map(el => el.dataset.resourceId);
  
    for (let i = 0; i < siblingIds.length; i++) {
      if (siblingIds[i] === draggedId) {
        await bookmarks.move(draggedId, { index: i });
      }
    }
  
    dragging.classList.remove('dragging');
  });
  

  footer.appendChild(createAddResourceButton(project))
  footer.appendChild(createDeleteProjectIcon(project))

  container.appendChild(clone)
}

async function makeResourceBlock(resource, project) {
  const { clone, title, addIcon, openIcon, deleteIcon, toggleIcon, container } =
    fetchTemplateParts('resource-template', {
      title: '.resource-title',
      addIcon: '.action-add-bookmark',
      openIcon: '.action-open-all',
      toggleIcon: '.action-toggle',
      deleteIcon: '.resource-delete-icon',
      container: '.resource-container'
    })

  title.textContent = resource.title
  title.addEventListener('click', () =>
    enableInlineEditing(title, resource.title, async val => {
      await bookmarks.update(resource.id, { title: val })
      await renderProjectDetails(project)
    })
  )

  addIcon.addEventListener('click', async () => {
    const { url, title } = await getCurrentTab()
    await bookmarks.create({ parentId: resource.id, url, title })
    await renderProjectDetails(project)
  })

  openIcon.addEventListener('click', async () => {
    const bookmarksList = await bookmarks.getChildren(resource.id)
    const urls = bookmarksList.filter(bm => bm.url).map(bm => bm.url)
    if (urls.length) chrome.windows.create({ url: urls, focused: true })
  })

  toggleIcon.addEventListener('click', () => {
    container.classList.toggle('hidden');
    toggleIcon.classList.toggle('fa-compress');
    toggleIcon.classList.toggle('fa-expand');
  });

  const bookmarksList = await bookmarks.getChildren(resource.id)
  bookmarksList.forEach(bm => {
    if (bm.url) container.appendChild(renderBookmarkItem(bm))
  })

  deleteIcon.addEventListener('click', async () => {
    if (!confirm(`Delete the resource group "${resource.title}"?`)) return
    await bookmarks.removeTree(resource.id)
    await renderProjectDetails(project)
  })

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
    
  return clone.firstElementChild
}

function renderBookmarkItem(bookmark) {
  const { clone, icon, link, urlText, editIcon, deleteIcon } =
    fetchTemplateParts('bookmark-template', {
      icon: '.bookmark-fallback-icon',
      link: '.bookmark-title',
      urlText: '.bookmark-url',
      editIcon: '.bookmark-edit-icon',
      deleteIcon: '.bookmark-delete-icon'
    })

  if (bookmark.url.startsWith('chrome://')) {
    icon.classList.remove('fa-link')
    icon.classList.add('fa-cog')
  } else {
    const f = document.createElement('img')
    f.src = favicon.get(bookmark.url);
    f.alt = 'favicon'
    f.className = 'bookmark-favicon'
    f.onload = () => {
      icon.replaceWith(f)
    }
  }

  link.href = bookmark.url
  link.textContent = bookmark.title
  urlText.textContent = bookmark.url

  editIcon.addEventListener('click', () => {
    enableInlineEditing(link, bookmark.title, async val => {
      await bookmarks.update(bookmark.id, { title: val })
      await renderProjectDetails(currentProject)
    })
  })

  deleteIcon.addEventListener('click', async () => {
    if (!confirm(`Delete bookmark "${bookmark.title}"?`)) return
    await bookmarks.remove(bookmark.id)
    await renderProjectDetails(currentProject)
  })

  return clone.firstElementChild
}

function createAddResourceButton(project) {
  const block = document.createElement('div')
  block.className = 'add-resource-block'
  block.innerHTML = `<i class="fa fa-plus"></i><span>Add Resource</span>`

  block.addEventListener('click', async () => {
    if (!project?.bookmarkId) return
    await bookmarks.create({
      parentId: project.bookmarkId,
      title: 'New Resource'
    })
    await renderProjectDetails(project)
  })

  return block
}

function createDeleteProjectIcon(project) {
  const icon = document.createElement('i')
  icon.title = 'Delete this project'
  icon.className = 'fa fa-trash-o project-delete-icon'

  icon.addEventListener('click', async () => {
    if (!confirm(`Delete project "${project.name}"?`)) return

    try {
      await bookmarks.removeTree(project.bookmarkId)
      await storage.remove(project.bookmarkId, 'sync')
    } catch (error) {
      console.warn(
        `Failed to delete project "${project.name}" with ID ${project.bookmarkId}:`,
        error
      )
    }

    currentProject = null
    document.getElementById('project-details').innerHTML = ''
    loadProjects()
  })

  return icon
}

function enableInlineEditing(el, currentValue, onSave, options = {}) {
  const { multiline = false, className = 'project-title-input' } = options

  const input = multiline
    ? document.createElement('textarea')
    : document.createElement('input')
  if (!multiline) input.type = 'text'

  input.value = currentValue
  input.className = className

  const finishEdit = () => {
    const val = input.value.trim()
    val && val !== currentValue ? onSave(val) : revert()
  }

  const revert = () => {
    el.textContent = currentValue
    input.replaceWith(el)
  }

  input.addEventListener('blur', finishEdit)
  input.addEventListener('keydown', e => {
    if (!multiline && e.key === 'Enter') input.blur()
    if (e.key === 'Escape') revert()
  })

  el.replaceWith(input)
  input.focus()
}

function createInlineEditableElement(
  tag,
  text,
  className,
  onSave,
  options = {}
) {
  const el = document.createElement(tag)
  el.className = className
  el.textContent = text
  el.style.whiteSpace = 'pre-wrap'
  el.addEventListener('click', () =>
    enableInlineEditing(el, text, onSave, options)
  )
  return el
}

function createStatusEl(project, emoji) {
  const statusDiv = document.createElement('div')
  statusDiv.textContent = emoji
  statusDiv.className = 'project-status clickable'

  statusDiv.addEventListener('click', () => {
    const select = document.createElement('select')
    Object.entries(PROJECT_STATUSES).forEach(([key, symbol]) => {
      const option = new Option(`${symbol} ${key}`, key)
      if (symbol === emoji) option.selected = true
      select.appendChild(option)
    })

    select.addEventListener('change', async () => {
      await moveProjectToStatus(project, select.value)
      await loadProjects(project.id)
    })

    select.addEventListener('blur', () => {
      const selectedSymbol = PROJECT_STATUSES[select.value] || emoji
      select.replaceWith(createStatusEl(project, selectedSymbol))
    })

    statusDiv.replaceWith(select)
    select.focus()
  })

  return statusDiv
}

async function moveProjectToStatus(project, newStatus) {
  const emoji = PROJECT_STATUSES[newStatus] || PROJECT_STATUSES.active
  const { name } = parseProjectName(project.name)
  const newTitle = `${emoji} ${name}`
  await bookmarks.update(project.bookmarkId, { title: newTitle })
}

function getCurrentTab() {
  return new Promise(resolve =>
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) =>
      resolve({ url: tab.url, title: tab.title })
    )
  )
}

function fetchTemplateParts(templateId, selectors = {}) {
  const template = document.getElementById(templateId)
  if (!template) throw new Error(`Template #${templateId} not found`)
  const clone = template.content.cloneNode(true)
  const parts = {}
  for (const [key, selector] of Object.entries(selectors)) {
    const el = clone.querySelector(selector)
    if (!el)
      console.warn(
        `Selector "${selector}" not found in template "${templateId}"`
      )
    parts[key] = el
  }
  return { clone, ...parts }
}

function parseProjectName(name) {
  const regex = /^(\u{1F7E2}|\u{2714}\u{FE0F}|\u{1F4E6})\s*(.*?)\s*$/u
  const match = name.match(regex)
  return match
    ? { status: match[1], name: match[2] }
    : { status: PROJECT_STATUSES.active, name }
}

function saveProjectNote(id, note) {
  return storage.set({ [id]: { note } })
}

async function getProjectNote(id) {
  const result = await storage.get([id])
  return result[id]?.note || ''
}

function getDragAfterElement(container, y) {
  const draggableElements = [...container.querySelectorAll('[draggable]:not(.dragging)')];

  return draggableElements.reduce((closest, child) => {
    const box = child.getBoundingClientRect();
    const offset = y - box.top - box.height / 2;
    if (offset < 0 && offset > closest.offset) {
      return { offset, element: child };
    } else {
      return closest;
    }
  }, { offset: Number.NEGATIVE_INFINITY }).element;
}
