const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Standard tuning roots (0-indexed to NOTES array)
const STRING_ROOTS = {
    1: 4,  // High E
    2: 11, // B
    3: 7,  // G
    4: 2,  // D
    5: 9,  // A
    6: 4   // Low E
};

// --- TRUE ACOUSTIC AUDIO ENGINE ---
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
const audioBuffers = {}; // Cache to store the downloaded mp3s

const CDN_URL = "https://raw.githubusercontent.com/gleitz/midi-js-soundfonts/gh-pages/FatBoy/acoustic_guitar_steel-mp3/";
const FILE_NOTES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const ROOT_MIDI = { 1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40 };

let config = { strings: [], mode: '', totalQuestions: 10 };
let gameState = { 
    currentQ: 0, 
    score: 0, 
    results: [], 
    timer: null, 
    currentAnswer: null, 
    questionType: '',
    questionStartTime: 0 
};

// PRELOADER: Downloads the needed sounds before the game starts
async function preloadSounds(activeStrings) {
    const filesToLoad = new Set();
    
    // Figure out exactly which audio files we need for the selected strings
    activeStrings.forEach(s => {
        for(let f = 0; f <= 12; f++) {
            const midiNote = ROOT_MIDI[s] + f;
            const octave = Math.floor(midiNote / 12) - 1;
            const noteName = FILE_NOTES[midiNote % 12];
            filesToLoad.add(`${noteName}${octave}`);
        }
    });

    // Download them all at the same time
    const loadPromises = Array.from(filesToLoad).map(async (fileName) => {
        if (!audioBuffers[fileName]) {
            try {
                const response = await fetch(`${CDN_URL}${fileName}.mp3`);
                const arrayBuffer = await response.arrayBuffer();
                const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
                audioBuffers[fileName] = audioBuffer;
            } catch (e) {
                console.error("Error preloading guitar sample:", e);
            }
        }
    });

    await Promise.all(loadPromises);
}

// Play the cached acoustic recording instantly
async function playGuitarSound(string, fret) {
    if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
    }

    const midiNote = ROOT_MIDI[string] + fret;
    const octave = Math.floor(midiNote / 12) - 1;
    const noteName = FILE_NOTES[midiNote % 12];
    const fileName = `${noteName}${octave}`;

    if (!audioBuffers[fileName]) return; // Failsafe if it didn't load

    const source = audioCtx.createBufferSource();
    source.buffer = audioBuffers[fileName];
    
    const gainNode = audioCtx.createGain();
    // BOOSTED VOLUME: Changed from 1 to 2.5
    gainNode.gain.setValueAtTime(10, audioCtx.currentTime); 
    gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 3.5);

    source.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    
    source.start(0);
}

// --- UI AND GAME LOGIC ---
function initFretboardUI() {
    const fb = document.getElementById('fretboard');
    fb.innerHTML = '';

    for(let s = 1; s <= 6; s++) {
        const label = document.createElement('div');
        label.className = 'string-label';
        label.textContent = `${s} (${NOTES[STRING_ROOTS[s]]})`;
        fb.appendChild(label);

        for(let f = 0; f <= 12; f++) {
            const fretDiv = document.createElement('div');
            fretDiv.className = 'fret';
            fretDiv.dataset.string = s;
            fretDiv.dataset.fret = f;
            
            const thickness = 1 + (s * 0.5); 
            fretDiv.style.setProperty('--string-thickness', `${thickness}px`);

            fretDiv.onclick = () => handleFretClick(s, f, fretDiv);
            
            const noteSpan = document.createElement('span');
            noteSpan.textContent = getNote(s, f);
            fretDiv.appendChild(noteSpan);
            
            fb.appendChild(fretDiv);
        }
    }

    fb.appendChild(createDiv('marker-cell', '')); 
    for(let f = 0; f <= 12; f++) {
        const markerCell = document.createElement('div');
        markerCell.className = 'marker-cell';

        if ([3, 5, 7, 9].includes(f)) {
            const dot = document.createElement('div');
            dot.className = 'fret-dot';
            markerCell.appendChild(dot);
        } else if (f === 12) {
            const doubleDot = document.createElement('div');
            doubleDot.className = 'double-dot';
            doubleDot.innerHTML = '<div class="fret-dot"></div><div class="fret-dot"></div>';
            markerCell.appendChild(doubleDot);
        }

        const text = document.createElement('div');
        text.textContent = f === 0 ? 'Nut' : f;
        markerCell.appendChild(text);

        fb.appendChild(markerCell);
    }
}

function createDiv(className, text) {
    const div = document.createElement('div');
    div.className = className;
    div.textContent = text;
    return div;
}

function getNote(string, fret) {
    let rootIndex = STRING_ROOTS[string];
    return NOTES[(rootIndex + fret) % 12];
}

document.querySelectorAll('input[name="game-mode"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
        const qGroup = document.getElementById('question-count-group');
        if (e.target.value === 'practice') {
            qGroup.style.display = 'none';
        } else {
            qGroup.style.display = 'block';
        }
    });
});

// Changed to async to wait for the preloader
async function startGame() {
    const cbs = document.querySelectorAll('.string-cb:checked');
    if (cbs.length === 0) { document.getElementById('string-error').style.display = 'block'; return; }
    document.getElementById('string-error').style.display = 'none';
    
    config.strings = Array.from(cbs).map(cb => parseInt(cb.value));
    config.mode = document.querySelector('input[name="game-mode"]:checked').value;
    config.totalQuestions = parseInt(document.getElementById('question-count-input').value) || 10;

    // Show loading state on button
    const startBtn = document.querySelector('#setup-screen button');
    const originalBtnText = startBtn.textContent;
    startBtn.textContent = "Loading Acoustic Sounds... ⏳";
    startBtn.disabled = true;

    // PRELOAD SOUNDS HERE
    await preloadSounds(config.strings);

    // Restore button
    startBtn.textContent = originalBtnText;
    startBtn.disabled = false;

    clearInterval(gameState.timer);
    gameState = { currentQ: 0, score: 0, results: [], timer: null, currentAnswer: null, questionType: '', questionStartTime: 0 };
    
    initFretboardUI();
    initMCOptions();
    switchScreen('game-screen');

    if (config.mode === 'practice') {
        document.getElementById('game-header').classList.add('hidden');
        document.getElementById('question-display').textContent = "Practice Mode: Click any fret to hear the note!";
        document.getElementById('fretboard-container').classList.remove('hidden');
        document.getElementById('mc-options').classList.add('hidden');
        document.getElementById('typing-container').classList.add('hidden');
        document.getElementById('back-btn').classList.remove('hidden');
    } else {
        document.getElementById('game-header').classList.remove('hidden');
        document.getElementById('back-btn').classList.add('hidden');
        document.getElementById('q-total').textContent = config.totalQuestions;
        document.getElementById('score-display').textContent = '0';
        nextQuestion();
    }
}

function initMCOptions() {
    const mcContainer = document.getElementById('mc-options');
    mcContainer.innerHTML = '';
    NOTES.forEach(note => {
        const btn = document.createElement('button');
        btn.className = 'mc-btn';
        btn.textContent = note;
        btn.onclick = () => checkAnswer(note);
        mcContainer.appendChild(btn);
    });
}

function nextQuestion() {
    clearInterval(gameState.timer);
    
    if (gameState.currentQ >= config.totalQuestions) {
        endGame();
        return;
    }

    gameState.currentQ++;
    document.getElementById('q-current').textContent = gameState.currentQ;
    
    document.getElementById('fretboard-container').classList.add('hidden');
    document.getElementById('mc-options').classList.add('hidden');
    document.getElementById('typing-container').classList.add('hidden');

    const targetString = config.strings[Math.floor(Math.random() * config.strings.length)];
    const targetFret = Math.floor(Math.random() * 13);
    const targetNote = getNote(targetString, targetFret);

    if (config.mode === 'visual') {
        const visualTypes = ['find-any', 'find-on-string', 'identify'];
        const qType = visualTypes[Math.floor(Math.random() * visualTypes.length)];
        gameState.questionType = qType;

        if (qType === 'find-any') {
            gameState.currentAnswer = targetNote; 
            document.getElementById('question-display').textContent = `Find any: ${targetNote}`;
            document.getElementById('fretboard-container').classList.remove('hidden');
        } 
        else if (qType === 'find-on-string') {
            gameState.currentAnswer = { s: targetString, f: targetFret }; 
            document.getElementById('question-display').textContent = `Find: ${targetNote} on ${targetString}${getOrdinal(targetString)} string`;
            document.getElementById('fretboard-container').classList.remove('hidden');
        } 
        else if (qType === 'identify') {
            gameState.currentAnswer = targetNote; 
            document.getElementById('question-display').textContent = `What note is String ${targetString}, Fret ${targetFret}?`;
            document.getElementById('mc-options').classList.remove('hidden');
        }
    } 
    else if (config.mode === 'typing') {
        gameState.questionType = 'typing';
        gameState.currentAnswer = targetNote; 
        document.getElementById('question-display').textContent = `What note is String ${targetString}, Fret ${targetFret}?`;
        document.getElementById('typing-container').classList.remove('hidden');
        document.getElementById('typing-input').value = '';
        document.getElementById('typing-input').focus();
    }

    gameState.questionText = document.getElementById('question-display').textContent;
    gameState.questionStartTime = Date.now();
    startTimer();
}

function startTimer() {
    let timeLeft = 10;
    document.getElementById('time-left').textContent = timeLeft;
    
    gameState.timer = setInterval(() => {
        timeLeft--;
        document.getElementById('time-left').textContent = timeLeft;
        if (timeLeft <= 0) {
            clearInterval(gameState.timer);
            checkAnswer(null, true); 
        }
    }, 1000);
}

function handleFretClick(s, f, fretDiv) {
    playGuitarSound(s, f);

    if (config.mode === 'practice') {
        fretDiv.classList.add('show-note');
        setTimeout(() => { fretDiv.classList.remove('show-note'); }, 1500);
        return;
    }

    if (!document.getElementById('fretboard-container').classList.contains('hidden')) {
        if (gameState.questionType === 'find-any') {
            checkAnswer(getNote(s, f));
        } else if (gameState.questionType === 'find-on-string') {
            checkAnswer({ s: s, f: f });
        }
    }
}

function handleTyping(e) {
    if (e.key === 'Enter') submitTyping();
}

function submitTyping() {
    const val = document.getElementById('typing-input').value.trim().toUpperCase();
    if (val === '') return; 
    checkAnswer(val);
}

function checkAnswer(userAnswer, isTimeout = false) {
    clearInterval(gameState.timer);
    
    let timeTaken = isTimeout ? 10.0 : ((Date.now() - gameState.questionStartTime) / 1000).toFixed(1);
    let isCorrect = false;
    let givenStr = "";
    let expectedStr = "";

    if (isTimeout) {
        givenStr = "Time Expired";
        if (gameState.questionType === 'find-on-string') {
            expectedStr = `Fret ${gameState.currentAnswer.f}`;
        } else {
            expectedStr = gameState.currentAnswer;
        }
    } 
    else {
        if (gameState.questionType === 'find-any' || gameState.questionType === 'identify' || gameState.questionType === 'typing') {
            isCorrect = (userAnswer === gameState.currentAnswer);
            expectedStr = gameState.currentAnswer;
            givenStr = userAnswer;
        } 
        else if (gameState.questionType === 'find-on-string') {
            isCorrect = (userAnswer.s === gameState.currentAnswer.s && userAnswer.f === gameState.currentAnswer.f);
            expectedStr = `Fret ${gameState.currentAnswer.f}`;
            givenStr = `String ${userAnswer.s}, Fret ${userAnswer.f}`;
        }
    }

    if (isCorrect) {
        gameState.score++;
        document.getElementById('score-display').textContent = gameState.score;
    }

    gameState.results.push({
        qText: gameState.questionText,
        correct: isCorrect,
        given: givenStr,
        expected: expectedStr,
        time: timeTaken
    });

    nextQuestion();
}

function endGame() {
    switchScreen('scoreboard-screen');
    document.getElementById('final-score').textContent = `Final Score: ${gameState.score} / ${config.totalQuestions}`;
    
    const resultsList = document.getElementById('results-list');
    resultsList.innerHTML = '';
    
    gameState.results.forEach((r, idx) => {
        const div = document.createElement('div');
        div.className = 'result-item';
        
        const statusIcon = r.correct ? '<span class="correct">✔ Correct</span>' : '<span class="incorrect">✘ Incorrect</span>';
        
        div.innerHTML = `
            <div><strong>Q${idx+1}:</strong> ${r.qText}</div>
            <div>${statusIcon}</div>
            <div class="answer-details">
                <strong>Your Answer:</strong> ${r.given} <br>
                <strong>Correct Answer:</strong> ${r.expected} <br>
                <strong>Time Taken:</strong> ${r.time}s
            </div>
        `;
        
        resultsList.appendChild(div);
    });
}

function showSetup() { switchScreen('setup-screen'); }

function switchScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(screenId).classList.add('active');
}

function getOrdinal(n) {
    const s = ["th", "st", "nd", "rd"];
    const v = n % 100;
    return (s[(v - 20) % 10] || s[v] || s[0]);
}