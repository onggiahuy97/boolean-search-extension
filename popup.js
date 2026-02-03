document.addEventListener('DOMContentLoaded', () => {
  const searchInput = document.getElementById('searchInput');
  const searchBtn = document.getElementById('searchBtn');
  const caseSensitive = document.getElementById('caseSensitive');
  const results = document.getElementById('results');
  const matchCount = document.getElementById('matchCount');
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const clearBtn = document.getElementById('clearBtn');

  let currentMatchIndex = 0;
  let totalMatches = 0;

  // Search when button clicked or Enter pressed
  searchBtn.addEventListener('click', performSearch);
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') performSearch();
  });

  // Navigation
  prevBtn.addEventListener('click', () => navigateMatch(-1));
  nextBtn.addEventListener('click', () => navigateMatch(1));

  // Clear highlights
  clearBtn.addEventListener('click', clearSearch);

  async function performSearch() {
    const query = searchInput.value.trim();
    if (!query) return;

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    // Inject content script if not already injected
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js']
      });
    } catch (e) {
      // Script might already be injected
    }

    // Send search request
    chrome.tabs.sendMessage(tab.id, {
      action: 'search',
      query: query,
      caseSensitive: caseSensitive.checked
    }, (response) => {
      if (response) {
        totalMatches = response.count;
        currentMatchIndex = response.count > 0 ? 1 : 0;
        updateMatchDisplay();
        results.classList.remove('hidden');
      }
    });
  }

  function navigateMatch(direction) {
    if (totalMatches === 0) return;
    
    currentMatchIndex += direction;
    if (currentMatchIndex > totalMatches) currentMatchIndex = 1;
    if (currentMatchIndex < 1) currentMatchIndex = totalMatches;

    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      chrome.tabs.sendMessage(tab.id, {
        action: 'navigate',
        index: currentMatchIndex - 1
      });
    });

    updateMatchDisplay();
  }

  async function clearSearch() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    chrome.tabs.sendMessage(tab.id, { action: 'clear' });
    results.classList.add('hidden');
    searchInput.value = '';
    searchInput.focus();
  }

  function updateMatchDisplay() {
    if (totalMatches === 0) {
      matchCount.textContent = 'No matches';
      matchCount.style.color = '#e94560';
    } else {
      matchCount.textContent = `${currentMatchIndex} of ${totalMatches} matches`;
      matchCount.style.color = '#4ecca3';
    }
  }
});
