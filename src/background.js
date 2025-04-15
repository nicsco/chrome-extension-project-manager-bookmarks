/*
chrome.action.onClicked.addListener(async () => {
  const { windowId } = await chrome.windows.getCurrent();
  const isOpen = await chrome.sidePanel.getOptions({ windowId });

  chrome.sidePanel.setOptions({
    path: "sidepanel.html",
    enabled: true,
  });

  // Toggle logic
  chrome.sidePanel.open({ windowId, open: !isOpen.open });
});
*/

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});
