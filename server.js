const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

const rooms = {};
const prompts = [
    "Name a fruit that starts with B",
    "Name a country in Africa",
    "Name a color in the rainbow",
    "Name a vehicle with 2 wheels",
    "Name a planet in our solar system"
];

function generateRoomCode() {
    return Math.random().toString(36).substring(2, 6).toUpperCase();
}

io.on('connection', (socket) => {
    socket.on('createRoom', (username) => {
        const roomCode = generateRoomCode();
        rooms[roomCode] = {
            players: [{ id: socket.id, username, score: 0, answer: null }],
            host: socket.id,
            round: 0,
            status: 'lobby'
        };
        socket.join(roomCode);
        socket.emit('roomCreated', roomCode);
        io.to(roomCode).emit('updatePlayers', rooms[roomCode].players);
    });

    socket.on('joinRoom', ({ username, roomCode }) => {
        const code = roomCode.toUpperCase();
        if (rooms[code] && rooms[code].status === 'lobby') {
            rooms[code].players.push({ id: socket.id, username, score: 0, answer: null });
            socket.join(code);
            socket.emit('roomJoined', code);
            io.to(code).emit('updatePlayers', rooms[code].players);
        } else {
            socket.emit('error', 'Room not found or game is currently in progress.');
        }
    });

    socket.on('startGame', (roomCode) => {
        if (rooms[roomCode] && rooms[roomCode].host === socket.id) {
            rooms[roomCode].status = 'playing';
            startRound(roomCode);
        }
    });

    socket.on('submitAnswer', ({ roomCode, answer }) => {
        const room = rooms[roomCode];
        if (room && room.status === 'playing') {
            const player = room.players.find(p => p.id === socket.id);
            if (player && !player.answer) {
                player.answer = answer.trim().toLowerCase();
            }
            
            // Check if everyone has answered to fast-track the round end
            if (room.players.every(p => p.answer !== null)) {
                clearTimeout(room.timer);
                endRound(roomCode);
            }
        }
    });

    socket.on('disconnect', () => {
        for (const roomCode in rooms) {
            const room = rooms[roomCode];
            room.players = room.players.filter(p => p.id !== socket.id);
            if (room.players.length === 0) {
                delete rooms[roomCode];
            } else {
                if (room.host === socket.id) room.host = room.players[0].id;
                io.to(roomCode).emit('updatePlayers', room.players);
            }
        }
    });
});

function startRound(roomCode) {
    const room = rooms[roomCode];
    if (room.round >= prompts.length) {
        io.to(roomCode).emit('gameOver', room.players.sort((a, b) => b.score - a.score));
        room.status = 'lobby';
        room.round = 0;
        room.players.forEach(p => p.score = 0);
        return;
    }

    room.players.forEach(p => p.answer = null);
    const prompt = prompts[room.round];
    io.to(roomCode).emit('newRound', { prompt, time: 30 });

    room.timer = setTimeout(() => endRound(roomCode), 30000);
}

function endRound(roomCode) {
    const room = rooms[roomCode];
    const answersCount = {};
    
    // Aggregate answers
    room.players.forEach(p => {
        if (p.answer) {
            answersCount[p.answer] = (answersCount[p.answer] || 0) + 1;
        }
    });

    // Score based on rarity
    const results = room.players.map(p => {
        let pts = 0;
        if (p.answer) {
            const count = answersCount[p.answer];
            if (count === 1) pts = 100; // Unique (rare)
            else if (count > 1) pts = 25; // Duplicate (common)
        }
        p.score += pts;
        return { username: p.username, answer: p.answer || '(No answer)', points: pts };
    });

    io.to(roomCode).emit('roundResults', { results, leaderboard: room.players });
    room.round++;
    
    // Show results for 7 seconds before next round
    setTimeout(() => startRound(roomCode), 7000); 
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
