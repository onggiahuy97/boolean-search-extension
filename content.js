// Boolean Search Content Script
(function() {
  // Avoid re-initialization
  if (window.booleanSearchInitialized) return;
  window.booleanSearchInitialized = true;

  const HIGHLIGHT_CLASS = 'boolean-search-highlight';
  const CURRENT_CLASS = 'boolean-search-current';
  let highlights = [];
  let currentIndex = 0;

  // Inject styles
  const style = document.createElement('style');
  style.textContent = `
    .${HIGHLIGHT_CLASS} {
      background-color: #ffeb3b !important;
      color: #000 !important;
      padding: 1px 2px;
      border-radius: 2px;
      box-shadow: 0 0 2px rgba(0,0,0,0.3);
    }
    .${CURRENT_CLASS} {
      background-color: #ff9800 !important;
      outline: 2px solid #ff5722;
    }
  `;
  document.head.appendChild(style);

  // Listen for messages from popup
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
      case 'search':
        const count = performSearch(request.query, request.caseSensitive);
        sendResponse({ count });
        break;
      case 'navigate':
        navigateTo(request.index);
        sendResponse({ success: true });
        break;
      case 'clear':
        clearHighlights();
        sendResponse({ success: true });
        break;
    }
    return true;
  });

  function performSearch(query, caseSensitive) {
    clearHighlights();

    // Parse the boolean query
    const terms = parseBooleanQuery(query);
    if (!terms) return 0;

    // Get all text nodes
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode: (node) => {
          // Skip script, style, and hidden elements
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          const tag = parent.tagName.toLowerCase();
          if (['script', 'style', 'noscript', 'iframe'].includes(tag)) {
            return NodeFilter.FILTER_REJECT;
          }
          if (parent.offsetParent === null && tag !== 'body') {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    const textNodes = [];
    while (walker.nextNode()) {
      textNodes.push(walker.currentNode);
    }

    // Find and highlight matches based on boolean logic
    const pageText = document.body.innerText;
    const flags = caseSensitive ? 'g' : 'gi';

    // Evaluate which terms to highlight based on boolean logic
    const termsToHighlight = evaluateBooleanTerms(terms, pageText, caseSensitive);

    if (termsToHighlight.length === 0) return 0;

    // Build combined regex for all terms to highlight
    const escapedTerms = termsToHighlight.map(t => escapeRegex(t));
    const combinedRegex = new RegExp(`(${escapedTerms.join('|')})`, flags);

    // Highlight matches in text nodes
    for (const textNode of textNodes) {
      const text = textNode.textContent;
      if (!combinedRegex.test(text)) continue;

      combinedRegex.lastIndex = 0; // Reset regex
      highlightTextNode(textNode, combinedRegex);
    }

    highlights = Array.from(document.querySelectorAll(`.${HIGHLIGHT_CLASS}`));

    if (highlights.length > 0) {
      currentIndex = 0;
      navigateTo(0);
    }

    return highlights.length;
  }

  function parseBooleanQuery(query) {
    // Tokenize the query
    const tokens = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < query.length; i++) {
      const char = query[i];

      if (char === '"') {
        inQuotes = !inQuotes;
        if (!inQuotes && current) {
          tokens.push({ type: 'term', value: current });
          current = '';
        }
      } else if (!inQuotes && char === ' ') {
        if (current) {
          if (current.toUpperCase() === 'AND') {
            tokens.push({ type: 'AND' });
          } else if (current.toUpperCase() === 'OR') {
            tokens.push({ type: 'OR' });
          } else {
            tokens.push({ type: 'term', value: current });
          }
          current = '';
        }
      } else if (!inQuotes && char === '(') {
        if (current) {
          tokens.push({ type: 'term', value: current });
          current = '';
        }
        tokens.push({ type: 'LPAREN' });
      } else if (!inQuotes && char === ')') {
        if (current) {
          tokens.push({ type: 'term', value: current });
          current = '';
        }
        tokens.push({ type: 'RPAREN' });
      } else {
        current += char;
      }
    }

    if (current) {
      if (current.toUpperCase() === 'AND') {
        tokens.push({ type: 'AND' });
      } else if (current.toUpperCase() === 'OR') {
        tokens.push({ type: 'OR' });
      } else {
        tokens.push({ type: 'term', value: current });
      }
    }

    return tokens;
  }

  function evaluateBooleanTerms(tokens, pageText, caseSensitive) {
    // Extract all terms from tokens
    const allTerms = tokens.filter(t => t.type === 'term').map(t => t.value);

    // Check which terms exist in the page
    const termExists = {};
    for (const term of allTerms) {
      const regex = new RegExp(escapeRegex(term), caseSensitive ? 'g' : 'gi');
      termExists[term.toLowerCase()] = regex.test(pageText);
    }

    // Simple boolean evaluation
    // If there's no explicit operator, treat spaces as AND
    const hasOperators = tokens.some(t => t.type === 'AND' || t.type === 'OR');

    if (!hasOperators) {
      // All terms must exist (implicit AND)
      const allExist = allTerms.every(t => termExists[t.toLowerCase()]);
      return allExist ? allTerms : [];
    }

    // Evaluate with operators
    // Build expression tree and evaluate
    const result = evaluateExpression(tokens, termExists);

    if (result.matches) {
      return result.terms;
    }
    return [];
  }

  function evaluateExpression(tokens, termExists) {
    // Simplified recursive descent parser for boolean expressions
    let pos = 0;

    function parseOr() {
      let left = parseAnd();

      while (pos < tokens.length && tokens[pos].type === 'OR') {
        pos++; // consume OR
        const right = parseAnd();
        // OR: either side matches
        const matches = left.matches || right.matches;
        const terms = [];
        if (left.matches) terms.push(...left.terms);
        if (right.matches) terms.push(...right.terms);
        left = { matches, terms };
      }

      return left;
    }

    function parseAnd() {
      let left = parsePrimary();

      while (pos < tokens.length && (tokens[pos].type === 'AND' || tokens[pos].type === 'term')) {
        if (tokens[pos].type === 'AND') {
          pos++; // consume AND
        }
        const right = parsePrimary();
        // AND: both sides must match
        const matches = left.matches && right.matches;
        const terms = matches ? [...left.terms, ...right.terms] : [];
        left = { matches, terms };
      }

      return left;
    }

    function parsePrimary() {
      if (pos >= tokens.length) {
        return { matches: false, terms: [] };
      }

      const token = tokens[pos];

      if (token.type === 'LPAREN') {
        pos++; // consume (
        const result = parseOr();
        if (pos < tokens.length && tokens[pos].type === 'RPAREN') {
          pos++; // consume )
        }
        return result;
      }

      if (token.type === 'term') {
        pos++;
        const matches = termExists[token.value.toLowerCase()] || false;
        return { matches, terms: matches ? [token.value] : [] };
      }

      return { matches: false, terms: [] };
    }

    return parseOr();
  }

  function escapeRegex(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlightTextNode(textNode, regex) {
    const text = textNode.textContent;
    const fragments = [];
    let lastIndex = 0;
    let match;

    regex.lastIndex = 0;
    while ((match = regex.exec(text)) !== null) {
      // Text before match
      if (match.index > lastIndex) {
        fragments.push(document.createTextNode(text.slice(lastIndex, match.index)));
      }

      // Highlighted match
      const span = document.createElement('span');
      span.className = HIGHLIGHT_CLASS;
      span.textContent = match[0];
      fragments.push(span);

      lastIndex = regex.lastIndex;
    }

    // Remaining text
    if (lastIndex < text.length) {
      fragments.push(document.createTextNode(text.slice(lastIndex)));
    }

    // Replace text node with fragments
    if (fragments.length > 0) {
      const parent = textNode.parentNode;
      fragments.forEach(frag => parent.insertBefore(frag, textNode));
      parent.removeChild(textNode);
    }
  }

  function navigateTo(index) {
    // Remove current highlight
    const current = document.querySelector(`.${CURRENT_CLASS}`);
    if (current) current.classList.remove(CURRENT_CLASS);

    if (highlights.length === 0) return;

    currentIndex = index;
    const target = highlights[index];
    if (target) {
      target.classList.add(CURRENT_CLASS);
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function clearHighlights() {
    // Remove all highlight spans and restore text
    const highlighted = document.querySelectorAll(`.${HIGHLIGHT_CLASS}`);
    highlighted.forEach(span => {
      const text = document.createTextNode(span.textContent);
      span.parentNode.replaceChild(text, span);
    });

    // Normalize to merge adjacent text nodes
    document.body.normalize();

    highlights = [];
    currentIndex = 0;
  }
})();

