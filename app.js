(() => {
  const intro = document.getElementById('intro');
  const home = document.getElementById('home');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Stage 1 intro is intentionally preserved: only the vortex rings rotate.
  const revealHome = () => {
    window.setTimeout(() => {
      intro.classList.add('hide');
      home.classList.add('ready');
      home.setAttribute('aria-hidden', 'false');
    }, reducedMotion ? 0 : 2900);
  };
  if (document.readyState === 'complete') revealHome();
  else window.addEventListener('load', revealHome, { once: true });

  const thread = document.getElementById('chatThread');
  const menuOptions = document.getElementById('menuOptions');
  const menuHint = document.getElementById('menuHint');
  const quickMenuTitle = document.getElementById('quickMenuTitle');
  const backButton = document.getElementById('backToCategories');
  const categoryButtons = [...menuOptions.querySelectorAll('[data-category]')];

  // Stage 2 navigation labels only. Product cards, prices and checkout are reserved for later stages.
  const sections = {
    games: {
      title: 'Top-up Games',
      prompt: 'Choose a game to explore.',
      items: ['Mobile Legends', 'PUBG Mobile', 'Valorant', 'Roblox']
    },
    bundle: {
      title: 'Special Bundle',
      prompt: 'Choose a bundle category.',
      items: ['Gaming Bundles', 'Digital Subscriptions', 'Special Offers']
    },
    fashion: {
      title: 'Fashion Store',
      prompt: 'Choose a fashion category.',
      items: ["Men’s Accessories", "Women’s Accessories", 'Featured Collections']
    },
    support: {
      title: 'Support',
      prompt: 'What do you need help with?',
      items: ['Order Help', 'Payment Help', 'Contact Support']
    }
  };

  let currentCategory = null;
  let currentItems = [];

  function addMessage(kind, title, body) {
    const message = document.createElement('div');
    message.className = `chat-message ${kind}-message`;

    if (kind === 'bot') {
      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      const image = document.createElement('img');
      image.src = 'assets/nuvora-logo.png';
      image.alt = 'NUVORA';
      avatar.appendChild(image);
      message.appendChild(avatar);
    }

    const bubble = document.createElement('div');
    bubble.className = `bubble ${kind === 'bot' ? 'bot-bubble' : 'user-bubble'}`;
    if (title) {
      const heading = document.createElement('strong');
      heading.textContent = title;
      bubble.appendChild(heading);
    }
    if (body) {
      const paragraph = document.createElement('p');
      paragraph.textContent = body;
      bubble.appendChild(paragraph);
    }
    const time = document.createElement('time');
    time.textContent = kind === 'user' ? 'NOW ✓✓' : 'NOW';
    bubble.appendChild(time);
    message.appendChild(bubble);
    thread.appendChild(message);
    // Scroll only the chat history area; never move the whole webpage.
    thread.scrollTo({ top: thread.scrollHeight, behavior: reducedMotion ? 'auto' : 'smooth' });
    return message;
  }

  function showOptions(items, category) {
    currentItems = items;
    currentCategory = category;
    menuOptions.replaceChildren();
    items.forEach((item, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `menu-option ${index % 2 === 0 ? 'option-left' : 'option-right'} subcategory-option`;
      button.textContent = item;
      button.addEventListener('click', () => selectSubcategory(item));
      menuOptions.appendChild(button);
    });
    quickMenuTitle.textContent = category;
    menuHint.textContent = 'Select an option to continue.';
    backButton.hidden = false;
  }

  function showCategories() {
    currentCategory = null;
    currentItems = [];
    quickMenuTitle.textContent = 'Quick Menu';
    menuHint.textContent = 'Choose a category to get started.';
    menuOptions.replaceChildren(...categoryButtons);
    categoryButtons.forEach((button) => button.setAttribute('aria-pressed', 'false'));
    backButton.hidden = true;
  }

  function selectCategory(button) {
    const key = button.dataset.category;
    const section = sections[key];
    if (!section) return;
    categoryButtons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    addMessage('user', button.dataset.choice, '');
    addMessage('bot', section.title, section.prompt);
    showOptions(section.items, section.title);
  }

  function selectSubcategory(item) {
    addMessage('user', item, '');
    addMessage('bot', `${item} selected`, 'This section is ready for its product list in Stage 3. No products or prices have been added yet.');
    menuHint.textContent = `${item} selected. You can go back to choose another option.`;
  }

  categoryButtons.forEach((button) => button.addEventListener('click', () => selectCategory(button)));
  backButton.addEventListener('click', () => {
    if (currentCategory) {
      addMessage('bot', 'Choose another category', 'You are back at the main categories.');
      showCategories();
    }
  });

  const mobileMenuButton = document.getElementById('mobileMenuButton');
  const nav = document.querySelector('.desktop-nav');
  mobileMenuButton.addEventListener('click', () => {
    const isOpen = nav.classList.toggle('open');
    mobileMenuButton.setAttribute('aria-expanded', String(isOpen));
    mobileMenuButton.setAttribute('aria-label', isOpen ? 'Close navigation' : 'Open navigation');
  });
  nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
    nav.classList.remove('open');
    mobileMenuButton.setAttribute('aria-expanded', 'false');
  }));

  document.getElementById('themeToggle').addEventListener('click', () => {
    document.body.classList.toggle('light-mode');
  });
})();
