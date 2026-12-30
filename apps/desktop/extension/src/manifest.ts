export const PUBLIC_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAm5Q6QhE4+awHyFW5AJAaaSAoGLYV11rPxjkCpYhMJAiAtvYKWX6pBol+Akx+UNJPc/H00SaCAQzGeFOe2bQPlEFpHWlH2VL+nprQVF43payxncyu8pljQw5b3tvpUoVcRgk8hqvAoOly2350ZN8VIUDmfQd6Qcdpd021SSvWddaidMEosmZSqlQcjsGJf263BmBx7UHoISj8FJXACbxxD1XoXphcbQnAf3eWmK/h8IjyZqwZ+nDVhSvGCPItlIZ1anLNw1KPh/alLnSVMTYDCxSZ7cVXZe2NaPsecwZgN62+JxuMuAj5kZvKLDWGJd0UxYCEf09SdwMP66tEbtEanQIDAQAB";

export const manifest = (version: string) => ({
  manifest_version: 3,
  name: "Genyxo",
  version,
  description: "__MSG_about__",
  default_locale: "en",
  key: PUBLIC_KEY,
  minimum_chrome_version: "125",
  icons: { 32: "icons/32.png", 128: "icons/128.png" },
  action: { default_title: "Genyxo", default_icon: { 32: "icons/32.png" } },
  background: { service_worker: "background.js", type: "module" },
  side_panel: { default_path: "panel.html" },
  permissions: [
    "debugger",
    "favicon",
    "nativeMessaging",
    "notifications",
    "scripting",
    "sidePanel",
    "storage",
    "tabGroups",
    "tabs",
  ],
  host_permissions: ["http://*/*", "https://*/*"],
  content_security_policy: {
    extension_pages:
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src blob:; object-src 'none'; base-uri 'none'; form-action 'none'",
  },
  commands: {
    _execute_action: { suggested_key: { default: "Alt+G" } },
    "new-chat": {
      suggested_key: { default: "Alt+N" },
      description: "__MSG_newChat__",
    },
    dictate: {
      suggested_key: { default: "Alt+D" },
      description: "__MSG_dictate__",
    },
  },
});
