const $ = id => document.getElementById(id);

console.log('NOVA popup.js loaded');

// Wait for DOM to be ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPopup);
} else {
  initPopup();
}

function initPopup() {
  console.log('Initializing popup');

  // Load saved settings
  chrome.storage.local.get(['apiKey', 'userLevel', 'voiceOn', 'chainOn', 'avatarOn', 'novaActive'], (data) => {
    console.log('Loaded settings:', data);
    if (data.apiKey) $('api-key-input').value = data.apiKey;
    if (data.userLevel) {
      document.querySelectorAll('.level-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.level === data.userLevel);
      });
    } else {
      document.querySelector('[data-level="intermediate"]').classList.add('active');
    }
  });

  // Level button click handlers
  document.querySelectorAll('.level-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      console.log('Level button clicked:', btn.dataset.level);
      document.querySelectorAll('.level-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      chrome.storage.local.set({ userLevel: btn.dataset.level });
      showMsg('Level changed to ' + btn.dataset.level, '#4ecba0');
    });
  });

  // Auto-save API key on input
  const apiKeyInput = $('api-key-input');
  if (apiKeyInput) {
    apiKeyInput.addEventListener('input', () => {
      console.log('API key input updated');
      chrome.storage.local.set({ apiKey: apiKeyInput.value });
    });
  }

  // Save key button
  const saveKeyBtn = $('save-key-btn');
  if (saveKeyBtn) {
    saveKeyBtn.addEventListener('click', () => {
      console.log('Save key button clicked');
      const apiKey = apiKeyInput.value.trim();
      if (!apiKey) {
        showMsg('Enter your API key first', '#e87060');
        return;
      }
      chrome.storage.local.set({ apiKey: apiKey });
      showMsg('API key saved ✓', '#4ecba0');
    });
  }

  // Teach Me button
  const launchBtn = $('launch-btn');
  if (launchBtn) {
    launchBtn.addEventListener('click', async () => {
      console.log('Launch button clicked');
      const apiKey = $('api-key-input').value.trim();
      if (!apiKey) {
        showMsg('Enter your API key first', '#e87060');
        return;
      }

      const userLevel = document.querySelector('.level-btn.active').dataset.level;
      console.log('Starting NOVA with level:', userLevel);
      
      const settings = {
        apiKey,
        userLevel: userLevel,
        voiceOn: true,
        chainOn: true,
        avatarOn: true
      };

      chrome.storage.local.set(settings);

      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) {
          showMsg('No active tab found', '#e87060');
          return;
        }

        if (!isInjectableUrl(tab.url)) {
          showMsg('This page does not allow NOVA here', '#e87060');
          return;
        }

        await ensureContentScript(tab.id);
        console.log('Sending message to tab:', tab.id);

        chrome.tabs.sendMessage(tab.id, {
          type: 'NOVA_START',
          settings
        }).then(() => {
          console.log('Message sent successfully');
          showMsg('NOVA is loading...', '#4ecba0');
          setTimeout(() => window.close(), 800);
        }).catch(err => {
          console.error('Send message error:', err);
          showMsg('Error: ' + err.message, '#e87060');
        });
      } catch (err) {
        console.error('Launch error:', err);
        showMsg('Error: ' + err.message, '#e87060');
      }
    });
  } else {
    console.error('Launch button not found!');
  }
}

function isInjectableUrl(url) {
  return typeof url === 'string' && /^https?:/i.test(url);
}

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'NOVA_PING' });
    return;
  } catch (err) {
    const needsInjection = /Receiving end does not exist|Could not establish connection/i.test(err?.message || '');
    if (!needsInjection) throw err;
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['scripts/content.js']
  });

  await new Promise(resolve => setTimeout(resolve, 150));
}

function showMsg(text, color = '#4ecba0') {
  console.log('Showing message:', text);
  const el = $('status-msg');
  if (el) {
    el.textContent = text;
    el.style.color = color;
    el.style.opacity = '1';
    setTimeout(() => el.style.opacity = '0', 2000);
  }
}
