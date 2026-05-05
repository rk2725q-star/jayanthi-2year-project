// State Management
let currentView = 'home';
const views = {
    home: document.getElementById('home-screen'),
    rps: document.getElementById('rps-game'),
    guess: document.getElementById('guess-game'),
    flash: document.getElementById('flash-game')
};

const navItems = document.querySelectorAll('.nav-item');

// Game Modes & Multiplayer
let peer = null;
let conn = null;
let isHost = false;
let gameMode = 'bot'; // 'bot' or 'human'
let roomPassword = '';

// Game States
let rpsState = { userScore: 0, cpuScore: 0, myChoice: null, p2Choice: null };
let guessState = { target: 0, attempts: 10, history: [] };
let flashState = { active: false, startTime: 0, bestTime: Infinity, timeoutId: null };

// Navigation
function switchGame(viewId) {
    Object.keys(views).forEach(id => {
        views[id].classList.toggle('active', id === viewId);
    });

    navItems.forEach(item => {
        item.classList.toggle('active', item.getAttribute('data-game') === viewId);
    });

    currentView = viewId;
    window.scrollTo(0, 0);

    // Reset view to mode selection if not home
    if (viewId !== 'home') {
        resetToModeSelection(viewId);
    }
}

function resetToModeSelection(type) {
    document.getElementById(`${type}-mode-selection`).style.display = 'grid';
    document.getElementById(`${type}-lobby`).style.display = 'none';
    document.getElementById(`${type}-content`).style.display = 'none';
    document.getElementById(`${type}-footer`).style.display = 'none';
    document.getElementById(`${type}-mode-text`).textContent = "Select game mode to begin.";
    
    // Close connections if any
    if (conn) conn.close();
}

function initGameMode(type, mode) {
    gameMode = mode;
    document.getElementById(`${type}-mode-selection`).style.display = 'none';
    
    if (mode === 'bot') {
        document.getElementById(`${type}-content`).style.display = 'block';
        document.getElementById(`${type}-footer`).style.display = 'block';
        document.getElementById(`${type}-mode-text`).textContent = "Playing vs Bot";
        document.getElementById('p2-label').textContent = "CPU";
        resetGame(type);
    }
}

// --- Multiplayer / PeerJS Logic ---
function showLobby(type) {
    document.getElementById(`${type}-mode-selection`).style.display = 'none';
    document.getElementById(`${type}-lobby`).style.display = 'block';
    document.getElementById(`${type}-mode-text`).textContent = "Multiplayer Lobby";
    
    if (!peer) {
        peer = new Peer();
        peer.on('open', (id) => {
            ['rps', 'guess', 'flash'].forEach(t => {
                const el = document.getElementById(`${t}-my-id`);
                if (el) el.textContent = id;
            });
        });
        
        peer.on('connection', (connection) => {
            conn = connection;
            setupConnectionHandlers();
        });
    }
}

function switchLobbyTab(type, tab) {
    document.getElementById(`${type}-create-tab`).style.display = tab === 'create' ? 'block' : 'none';
    document.getElementById(`${type}-join-tab`).style.display = tab === 'join' ? 'block' : 'none';
    const tabs = document.querySelectorAll(`#${type}-lobby .tab-btn`);
    tabs[0].classList.toggle('active', tab === 'create');
    tabs[1].classList.toggle('active', tab === 'join');
}

function copyId(type) {
    const id = document.getElementById(`${type}-my-id`).textContent;
    navigator.clipboard.writeText(id);
    const status = document.getElementById(`${type}-lobby-status`);
    status.textContent = "ID Copied to clipboard!";
    setTimeout(() => status.textContent = "Waiting for connection...", 2000);
}

function createRoom(type) {
    roomPassword = document.getElementById(`${type}-create-pass`).value;
    isHost = true;
    document.getElementById(`${type}-lobby-status`).textContent = "Room Created. Waiting for opponent...";
}

function joinRoom(type) {
    const targetId = document.getElementById(`${type}-join-id`).value;
    roomPassword = document.getElementById(`${type}-join-pass`).value;
    if (!targetId) return;
    
    isHost = false;
    document.getElementById(`${type}-lobby-status`).textContent = "Connecting...";
    conn = peer.connect(targetId);
    setupConnectionHandlers();
}

function setupConnectionHandlers() {
    conn.on('open', () => {
        // Send verification if joining
        if (!isHost) {
            conn.send({ type: 'verify', password: roomPassword });
        }
    });

    conn.on('data', (data) => {
        handlePeerData(data);
    });

    conn.on('close', () => {
        alert("Opponent disconnected.");
        location.reload();
    });
}

function handlePeerData(data) {
    const type = currentView;
    const status = document.getElementById(`${type}-lobby-status`);

    switch(data.type) {
        case 'verify':
            if (data.password === roomPassword) {
                conn.send({ type: 'verified' });
                startMultiplayerGame(type);
            } else {
                conn.send({ type: 'error', msg: 'Wrong Password' });
                conn.close();
            }
            break;
        case 'verified':
            startMultiplayerGame(type);
            break;
        case 'error':
            alert(data.msg);
            break;
        case 'rpsChoice':
            rpsState.p2Choice = data.choice;
            checkRPSWinner();
            break;
        case 'guessUpdate':
            processGuess(data.val, 'p2');
            break;
        case 'flashStart':
            showTarget();
            break;
        case 'flashTime':
            compareFlashTimes(data.time);
            break;
        case 'reset':
            resetGame(data.game, true);
            break;
    }
}

function startMultiplayerGame(type) {
    document.getElementById(`${type}-lobby`).style.display = 'none';
    document.getElementById(`${type}-content`).style.display = 'block';
    document.getElementById(`${type}-footer`).style.display = 'block';
    document.getElementById(`${type}-mode-text`).textContent = "vs Human";
    document.getElementById('p1-label').textContent = isHost ? "YOU (P1)" : "YOU (P2)";
    document.getElementById('p2-label').textContent = isHost ? "OPPONENT (P2)" : "OPPONENT (P1)";
    
    gameMode = 'human';
    resetGame(type);
}

// --- Rock Paper Scissors Logic ---
const rpsChoices = ['rock', 'paper', 'scissors'];
const rpsMessage = document.getElementById('rps-message');
const userScoreEl = document.getElementById('user-score');
const cpuScoreEl = document.getElementById('cpu-score');

document.querySelectorAll('#rps-controls .choice-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const userChoice = btn.getAttribute('data-choice');
        if (gameMode === 'bot') {
            const cpuChoice = rpsChoices[Math.floor(Math.random() * 3)];
            playRPS(userChoice, cpuChoice);
        } else {
            if (rpsState.myChoice) return; // Wait for round reset
            rpsState.myChoice = userChoice;
            rpsMessage.textContent = "Waiting for opponent...";
            conn.send({ type: 'rpsChoice', choice: userChoice });
            checkRPSWinner();
        }
    });
});

function playRPS(user, cpu) {
    let result = '';
    const emojis = { rock: '🪨', paper: '📄', scissors: '✂️' };

    if (user === cpu) {
        result = "It's a draw!";
    } else if (
        (user === 'rock' && cpu === 'scissors') ||
        (user === 'paper' && cpu === 'rock') ||
        (user === 'scissors' && cpu === 'paper')
    ) {
        result = "You win this round!";
        rpsState.userScore++;
    } else {
        result = "CPU wins this round!";
        rpsState.cpuScore++;
    }

    rpsMessage.innerHTML = `${emojis[user]} vs ${emojis[cpu]} <br> <strong>${result}</strong>`;
    userScoreEl.textContent = rpsState.userScore;
    cpuScoreEl.textContent = rpsState.cpuScore;

    if (rpsState.userScore >= 3 || rpsState.cpuScore >= 3) {
        const finalMsg = rpsState.userScore >= 3 ? "Sequence Complete: You Won!" : "Sequence Failed: CPU Won!";
        rpsMessage.innerHTML = `<span style="color: ${rpsState.userScore >= 3 ? '#22c55e' : '#ef4444'}">${finalMsg}</span>`;
        setTimeout(() => resetGame('rps'), 3000);
    }
}

function checkRPSWinner() {
    if (!rpsState.myChoice || !rpsState.p2Choice) return;
    
    const emojis = { rock: '🪨', paper: '📄', scissors: '✂️' };
    let result = '';
    
    if (rpsState.myChoice === rpsState.p2Choice) {
        result = "It's a draw!";
    } else if (
        (rpsState.myChoice === 'rock' && rpsState.p2Choice === 'scissors') ||
        (rpsState.myChoice === 'paper' && rpsState.p2Choice === 'rock') ||
        (rpsState.myChoice === 'scissors' && rpsState.p2Choice === 'paper')
    ) {
        result = "You win this round!";
        rpsState.userScore++;
    } else {
        result = "Opponent wins round!";
        rpsState.cpuScore++;
    }

    rpsMessage.innerHTML = `${emojis[rpsState.myChoice]} vs ${emojis[rpsState.p2Choice]} <br> <strong>${result}</strong>`;
    userScoreEl.textContent = rpsState.userScore;
    cpuScoreEl.textContent = rpsState.cpuScore;
    
    // Reset choices for next round
    rpsState.myChoice = null;
    rpsState.p2Choice = null;
}

// --- Guess Logic ---
const guessInput = document.getElementById('guess-input');
const guessBtn = document.getElementById('guess-btn');
const guessMessage = document.getElementById('guess-message');
const attemptsCount = document.getElementById('guess-p1-attempts');
const guessHistory = document.getElementById('guess-history');

guessBtn.addEventListener('click', handleGuess);
guessInput.addEventListener('keypress', (e) => { if (e.key === 'Enter') handleGuess(); });

function handleGuess() {
    const val = parseInt(guessInput.value);
    if (isNaN(val) || val < 1 || val > 100) return;
    
    if (gameMode === 'bot') {
        processGuess(val, 'p1');
    } else {
        conn.send({ type: 'guessUpdate', val: val });
        processGuess(val, 'p1');
    }
}

function processGuess(val, player) {
    guessState.attempts--;
    attemptsCount.textContent = guessState.attempts;
    
    let resultClass = '';
    let msg = '';

    if (val === guessState.target) {
        msg = player === 'p1' ? "CORRECT! You found it!" : "Opponent found it!";
        resultClass = 'correct';
        guessBtn.disabled = true;
    } else if (val < guessState.target) {
        msg = "Higher!";
        resultClass = 'low';
    } else {
        msg = "Lower!";
        resultClass = 'high';
    }

    guessMessage.textContent = msg;
    const item = document.createElement('div');
    item.className = `history-item ${resultClass}`;
    item.textContent = val;
    guessHistory.appendChild(item);
    
    guessInput.value = '';
}

// --- Flash Logic ---
const flashArea = document.getElementById('flash-area');
const flashTarget = document.getElementById('flash-target');
const flashStartBtn = document.getElementById('flash-start-btn');
const flashMessage = document.getElementById('flash-message');
const bestTimeEl = document.getElementById('best-flash-time');

flashStartBtn.addEventListener('click', () => {
    if (gameMode === 'bot') {
        startFlashGame();
    } else if (isHost) {
        const delay = Math.random() * 3000 + 1000;
        conn.send({ type: 'flashStart' });
        setTimeout(showTarget, delay);
    }
});

flashTarget.addEventListener('mousedown', recordReaction);

function startFlashGame() {
    flashStartBtn.style.display = 'none';
    flashMessage.textContent = "Wait for the paper...";
    const delay = Math.random() * 3000 + 1000;
    flashState.timeoutId = setTimeout(showTarget, delay);
}

function showTarget() {
    flashStartBtn.style.display = 'none';
    const areaRect = flashArea.getBoundingClientRect();
    const maxX = areaRect.width - 80;
    const maxY = areaRect.height - 80;
    
    flashTarget.style.left = (Math.random() * maxX) + 'px';
    flashTarget.style.top = (Math.random() * maxY) + 'px';
    flashTarget.style.display = 'flex';
    
    flashState.startTime = performance.now();
    flashState.active = true;
}

function recordReaction() {
    if (!flashState.active) return;
    const time = ((performance.now() - flashState.startTime) / 1000).toFixed(3);
    flashState.active = false;
    flashTarget.style.display = 'none';
    
    if (gameMode === 'human') {
        conn.send({ type: 'flashTime', time: time });
        flashMessage.textContent = `Your time: ${time}s. Waiting for opponent...`;
    } else {
        flashMessage.innerHTML = `Reaction: <strong>${time}s</strong>`;
        if (time < flashState.bestTime) { flashState.bestTime = time; bestTimeEl.textContent = time; }
        flashStartBtn.style.display = 'flex';
    }
}

function compareFlashTimes(oppTime) {
    // Basic implementation: first one to finish sends time, wait for other
    // For simplicity, let's just show both.
    flashMessage.innerHTML = `Opponent: ${oppTime}s <br> You: ${flashMessage.textContent.split(': ')[1] || '?'}`;
    flashStartBtn.style.display = 'flex';
}

// --- Shared Reset Logic ---
function resetGame(type, fromRemote = false) {
    if (gameMode === 'human' && !fromRemote) {
        conn.send({ type: 'reset', game: type });
    }

    if (type === 'rps') {
        rpsState = { userScore: 0, cpuScore: 0, myChoice: null, p2Choice: null };
        userScoreEl.textContent = '0'; cpuScoreEl.textContent = '0';
        rpsMessage.textContent = 'Choose your move';
    } else if (type === 'guess') {
        // If human mode, host syncs the target
        if (isHost || gameMode === 'bot') guessState.target = Math.floor(Math.random() * 100) + 1;
        guessState.attempts = 10;
        guessMessage.textContent = 'Enter your first guess';
        attemptsCount.textContent = '10';
        guessHistory.innerHTML = '';
        guessBtn.disabled = false;
    } else if (type === 'flash') {
        flashState.bestTime = Infinity;
        bestTimeEl.textContent = '--';
        flashMessage.textContent = 'Wait for it...';
        clearTimeout(flashState.timeoutId);
        flashTarget.style.display = 'none';
        flashStartBtn.style.display = 'flex';
    }
}

// Event Listeners for back buttons and nav
navItems.forEach(item => item.addEventListener('click', () => switchGame(item.getAttribute('data-game'))));
document.getElementById('home-btn').addEventListener('click', () => switchGame('home'));
