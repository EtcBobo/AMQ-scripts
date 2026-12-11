// ==UserScript==
// @name         Raid Bosses vs Raiders
// @namespace    https://github.com/klouie1092
// @version      0.1.0
// @description  Raid Bosses vs Raiders game mode for AMQ
// @author       Shinks
// @match        https://*.animemusicquiz.com/*
// @grant        none
// @require      https://github.com/joske2865/AMQ-Scripts/raw/master/common/amqScriptInfo.js
// @icon         https://www.google.com/s2/favicons?sz=64&domain=animemusicquiz.com
// ==/UserScript==

"use strict";

(function () {
    const MAX_LIVES = 20;
    const DEFAULT_LIVES = 10;
    const REQUIRED_PLAYERS = 6;
    const BOSS_TEAM = 1;
    const BLOCKER_TEAM = 2;
    const ATTACKER_TEAM = 3;
    const HEALER_TEAM = 4;
    const BOSS_DAMAGE = 3;
    const BLOCK_AMOUNT = 2;
    const ATTACKER_BASE_DAMAGE = 2;
    const HEAL_AMOUNT = 1;

    // Raiders' final score settings.
    const TOTAL_SONGS = 35;
    const SURVIVAL_POINTS = 500;
    const SURVIVAL_CAP = 600;
    const ROLE_POINT = 40;
    const ROUND_SURVIVED_POINT = 5;
    const SPEED_BONUS_PER_ROUND = 10;
    const UNBLOCKED_PENALTY = 25;

    let nvpInProgress = false;
    let nvpState = null;

    if (typeof Listener === "undefined") return;

    // Wait for AMQ to finish loading.
    const loadInterval = setInterval(() => {
        if (document.querySelector("#loadingScreen.hidden")) {
            clearInterval(loadInterval);
            setup();
        }
    }, 500);

    function setup() {
        new Listener("game chat update", (data) => {
            if (!data || !Array.isArray(data.messages)) return;

            for (const message of data.messages) {
                if (!message || message.sender !== selfName) continue;

                if (
                    typeof message.message !== "string" ||
                    !/^\/rb(?:\s|$)/i.test(message.message.trim())
                ) {
                    continue;
                }

                parseCommand(message.message);
            }
        }).bindListener();

        new Listener("answer results", (result) => {
            if (nvpInProgress) {
                processAnswerResults(result);
            }
        }).bindListener();

        console.log("[Raid Bosses vs Raiders] Listeners registered.");
    }

    function sendChatMessage(msg) {
        if (!socket?.sendCommand) {
            console.warn("[Raid Bosses vs Raiders] AMQ socket is unavailable.");
            return;
        }

        socket.sendCommand({
            type: "lobby",
            command: "game chat message",
            data: {
                msg,
                teamMessage: false
            }
        });
    }

    function getPlayers() {
        if (typeof quiz === "undefined" || !quiz?.players) return [];
        return Object.values(quiz.players);
    }

    function parseCommand(input) {
        const parts = input.trim().split(/\s+/);
        const args = parts.slice(1);

        if (args[0]?.toLowerCase() === "stop") {
            if (nvpInProgress) {
                stopNvpGame("Raid Bosses vs Raiders stopped.");
            } else {
                sendChatMessage("No Raid Bosses vs Raiders game is currently running.");
            }
            return;
        }

        if (args.length > 1) {
            sendChatMessage("Usage: /rb [number of lives] or /rb stop");
            return;
        }

        const initialLives = args.length === 0
            ? DEFAULT_LIVES
            : Number(args[0]);

        if (!Number.isInteger(initialLives) || initialLives <= 0) {
            sendChatMessage("Please enter a positive whole number of lives.");
            return;
        }

        if (initialLives > MAX_LIVES) {
            sendChatMessage(`Lives cannot be higher than ${MAX_LIVES}.`);
            return;
        }

        if (nvpInProgress) {
            sendChatMessage("Raid Bosses vs Raiders is already in progress.");
            return;
        }

        if (typeof quiz === "undefined" || !quiz?.players) {
            sendChatMessage("Unable to read the current lobby players.");
            return;
        }

        const players = getPlayers();


        const bosses = players.filter(p => Number(p.teamNumber) === BOSS_TEAM);
        const blocker = players.filter(p => Number(p.teamNumber) === BLOCKER_TEAM);
        const attacker = players.filter(p => Number(p.teamNumber) === ATTACKER_TEAM);
        const healer = players.filter(p => Number(p.teamNumber) === HEALER_TEAM);



        nvpState = {
            bosses: bosses.map(p => ({ id: p.gamePlayerId, name: p.name })),
            blocker: { id: blocker[0].gamePlayerId, name: blocker[0].name },
            attacker: { id: attacker[0].gamePlayerId, name: attacker[0].name },
            healer: { id: healer[0].gamePlayerId, name: healer[0].name },
            bossLives: initialLives,
            raiderLives: initialLives,
            startingLives: initialLives,
            attackerStack: 0,
            rounds: 0,
            bossCorrectRounds: 0,
            damageDealt: 0,
            damageBlocked: 0,
            livesHealed: 0,
            unblockedHits: 0
        };

        nvpInProgress = true;

        sendChatMessage(
            `Raid Bosses vs Raiders started with ${initialLives} lives per team!`
        );
        sendChatMessage(
            `Raid Bosses: ${nvpState.bosses.map(p => p.name).join(", ")}`
        );
        sendChatMessage(`Blocker: ${nvpState.blocker.name}`);
        sendChatMessage(`Attacker: ${nvpState.attacker.name}`);
        sendChatMessage(`Healer: ${nvpState.healer.name}`);

        sendNvpScore();
    }

    function processAnswerResults(result) {
        if (!nvpInProgress || !nvpState) return;

        const currentIds = new Set(getPlayers().map(p => p.gamePlayerId));
        const rosterIds = [
            ...nvpState.bosses.map(p => p.id),
            nvpState.blocker.id,
            nvpState.attacker.id,
            nvpState.healer.id
        ];

        if (rosterIds.some(id => !currentIds.has(id))) {
            stopNvpGame("A player left. Raid Bosses vs Raiders stopped.");
            return;
        }

        const resultsByPlayer = new Map();

        for (const playerResult of result.players || []) {
            resultsByPlayer.set(
                playerResult.gamePlayerId,
                playerResult.correct === true
            );
        }

        const isCorrect = id => resultsByPlayer.get(id) === true;

        // The Raid Bosses share one answer, so any flagged correct counts for the team.
        const bossesCorrect = nvpState.bosses.some(p => isCorrect(p.id));
        const blockerCorrect = isCorrect(nvpState.blocker.id);
        const attackerCorrect = isCorrect(nvpState.attacker.id);
        const healerCorrect = isCorrect(nvpState.healer.id);

        nvpState.rounds += 1;
        if (bossesCorrect) nvpState.bossCorrectRounds += 1;

        // Everyone correct: no changes to lives or the attacker's stack.
        if (bossesCorrect && blockerCorrect && attackerCorrect && healerCorrect) {
            sendChatMessage("Everyone got the song right! No changes.");
            sendNvpScore();
            checkSongLimit();
            return;
        }

        // Healer heals the Raiders by 1 (cap 20). Applied before damage.
        if (healerCorrect && nvpState.raiderLives < MAX_LIVES) {
            const livesBefore = nvpState.raiderLives;
            nvpState.raiderLives = Math.min(
                MAX_LIVES,
                nvpState.raiderLives + HEAL_AMOUNT
            );
            nvpState.livesHealed += nvpState.raiderLives - livesBefore;
            sendChatMessage(
                `${nvpState.healer.name} (Healer) healed the Raiders by ${HEAL_AMOUNT} life!`
            );
        }

        let damageToRaiders = 0;
        let damageToBosses = 0;

        // Raid Bosses attack the Raiders; the Blocker reduces it by 2 if also correct.
        if (bossesCorrect) {
            if (blockerCorrect) {
                damageToRaiders = Math.max(0, BOSS_DAMAGE - BLOCK_AMOUNT);
                nvpState.damageBlocked += BOSS_DAMAGE - damageToRaiders;
                sendChatMessage(
                    `${nvpState.blocker.name} (Blocker) blocked ${BLOCK_AMOUNT} damage! The Raid Bosses dealt ${damageToRaiders} damage to the Raiders.`
                );
            } else {
                damageToRaiders = BOSS_DAMAGE;
                nvpState.unblockedHits += 1;
                sendChatMessage(
                    `The Raid Bosses dealt ${BOSS_DAMAGE} damage to the Raiders!`
                );
            }
        }

        // Attacker logic.
        if (attackerCorrect) {
            if (bossesCorrect) {
                nvpState.attackerStack += 1;
                sendChatMessage(
                    `${nvpState.attacker.name} (Attacker) stacked up! Next attack bonus: +${nvpState.attackerStack}`
                );
            } else {
                damageToBosses = ATTACKER_BASE_DAMAGE + nvpState.attackerStack;
                sendChatMessage(
                    nvpState.attackerStack > 0
                        ? `${nvpState.attacker.name} (Attacker) dealt ${damageToBosses} damage to the Raid Bosses! (${ATTACKER_BASE_DAMAGE} + ${nvpState.attackerStack} bonus)`
                        : `${nvpState.attacker.name} (Attacker) dealt ${damageToBosses} damage to the Raid Bosses!`
                );
                nvpState.attackerStack = 0;
            }
        }

        // Apply damage after healing and attack calculations.
        const bossLivesBefore = nvpState.bossLives;
        nvpState.raiderLives = Math.max(0, nvpState.raiderLives - damageToRaiders);
        nvpState.bossLives = Math.max(0, nvpState.bossLives - damageToBosses);
        nvpState.damageDealt += bossLivesBefore - nvpState.bossLives;

        sendNvpScore();

        // Determine the winner after all effects have been applied.
        if (nvpState.bossLives <= 0 && nvpState.raiderLives <= 0) {
            finishNvpGame("Raid Bosses vs Raiders ended in a draw!", false);
        } else if (nvpState.bossLives <= 0) {
            finishNvpGame("Raid Bosses vs Raiders completed! The Raiders win!", true);
        } else if (nvpState.raiderLives <= 0) {
            finishNvpGame("Raid Bosses vs Raiders completed! The Raid Bosses win!", false);
        } else {
            checkSongLimit();
        }
    }

    // If all songs are played and nobody is out of lives, the team with more lives wins.
    function checkSongLimit() {
        if (!nvpInProgress || !nvpState || nvpState.rounds < TOTAL_SONGS) return;

        if (nvpState.raiderLives > nvpState.bossLives) {
            finishNvpGame("All songs played! The Raiders win on lives!", true);
        } else if (nvpState.raiderLives < nvpState.bossLives) {
            finishNvpGame("All songs played! The Raid Bosses win on lives!", false);
        } else {
            finishNvpGame("All songs played! It's a draw on lives!", false);
        }
    }

    function calculateRaiderScore(raidersWon) {
        const s = nvpState;

        const survival = Math.min(
            SURVIVAL_CAP,
            Math.round((s.raiderLives / s.startingLives) * SURVIVAL_POINTS)
        );
        const attack = s.damageDealt * ROLE_POINT;
        const block = s.damageBlocked * ROLE_POINT;
        const heal = s.livesHealed * ROLE_POINT;
        const roundsSurvived = s.rounds * ROUND_SURVIVED_POINT;
        const speed = raidersWon
            ? Math.max(0, TOTAL_SONGS - s.rounds) * SPEED_BONUS_PER_ROUND
            : 0;
        const penalty = s.unblockedHits * UNBLOCKED_PENALTY;

        const total = Math.max(
            0,
            survival + attack + block + heal + roundsSurvived + speed - penalty
        );

        return { survival, attack, block, heal, roundsSurvived, speed, penalty, total };
    }

    function finishNvpGame(message, raidersWon) {
        if (!nvpState) return;

        const score = calculateRaiderScore(raidersWon);
        const rounds = nvpState.rounds;

        sendChatMessage(message);
        sendChatMessage(
            `Raid Bosses' correct songs: ${nvpState.bossCorrectRounds}/${rounds}`
        );
        sendChatMessage(
            `Raiders' final score: ${score.total} ` +
            `(Lives: ${score.survival} | Attack: ${score.attack} | Block: ${score.block} | ` +
            `Heal: ${score.heal} | Rounds (${rounds}): ${score.roundsSurvived} | ` +
            `Speed: ${score.speed} | Penalty: -${score.penalty})`
        );

        nvpInProgress = false;
        nvpState = null;
    }

    function sendNvpScore() {
        if (!nvpState) return;

        sendChatMessage(
            `Raid Bosses vs Raiders: ${nvpState.bossLives}-${nvpState.raiderLives} | Attacker bonus: +${nvpState.attackerStack}`
        );
    }

    function stopNvpGame(message) {
        nvpInProgress = false;
        nvpState = null;
        sendChatMessage(message);
    }
})();
