export function openLink(url: string) {
  if (/^https?:/i.test(url)) void chrome.tabs.create({ url });
}
