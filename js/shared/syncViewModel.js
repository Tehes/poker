/* ==================================================================================================
MODULE BOUNDARY: Shared Sync View Model
================================================================================================== */

// The host builds the public table and private human seats separately. The Worker
// forwards each player only their own seat and, when applicable, their turn.

import {
	areHoleCardsFaceUp,
	getCurrentPhase,
	getPlayerHandStrengthLabel,
	isAllInRunout,
} from "../gameEngine.js";

export function getLivePlayerActionState(actionState, now = Date.now()) {
	if (!actionState?.name || !Number.isFinite(actionState.labelUntil)) {
		return null;
	}
	if (actionState.labelUntil <= now) {
		return null;
	}
	return {
		name: actionState.name,
		labelUntil: actionState.labelUntil,
	};
}

function getLivePlayerWinnerReactionState(player, now = Date.now()) {
	if (!player?.winnerReactionEmoji || !Number.isFinite(player.winnerReactionUntil)) {
		return null;
	}
	if (player.winnerReactionUntil <= now) {
		return null;
	}
	return {
		emoji: player.winnerReactionEmoji,
		visibleUntil: player.winnerReactionUntil,
	};
}

function shouldForceShowdownHoleCards(player, gameState) {
	return getCurrentPhase(gameState?.currentPhaseIndex) === "showdown" &&
		player.folded !== true &&
		player.holeCards.every(Boolean);
}

function areTableHoleCardsVisible(player, gameState) {
	return areHoleCardsFaceUp(player) || shouldForceShowdownHoleCards(player, gameState);
}

function shouldShowTableHandStrength(player, communityCards, gameState) {
	return gameState.currentPhaseIndex > 0 &&
		communityCards.length >= 3 &&
		areTableHoleCardsVisible(player, gameState);
}

function shouldShowTableWinProbability(player, gameState) {
	return (gameState.spectatorMode || isAllInRunout(gameState.players, gameState.currentBet)) &&
		gameState.currentPhaseIndex > 0 &&
		areTableHoleCardsVisible(player, gameState) &&
		typeof player.winProbability === "number";
}

function shouldShowSeatHandStrength(player, communityCards, gameState) {
	return gameState.currentPhaseIndex > 0 &&
		communityCards.length >= 3 &&
		!player.folded &&
		player.holeCards.every(Boolean);
}

function shouldShowSeatWinProbability(player, gameState) {
	return (gameState.spectatorMode || isAllInRunout(gameState.players, gameState.currentBet)) &&
		gameState.currentPhaseIndex > 0 &&
		!player.folded &&
		player.holeCards.every(Boolean) &&
		typeof player.winProbability === "number";
}

function buildPublicChipTransferState(gameState) {
	const chipTransfer = gameState?.chipTransfer;
	if (
		!chipTransfer ||
		!Number.isFinite(chipTransfer.startedAt) ||
		!Array.isArray(chipTransfer.transfers)
	) {
		return null;
	}

	const transfers = chipTransfer.transfers.filter((transfer) =>
		Number.isFinite(transfer?.seatIndex) &&
		Number.isFinite(transfer?.amount) &&
		Number.isFinite(transfer?.durationMs) &&
		Number.isFinite(transfer?.stepCount)
	);
	if (transfers.length === 0) {
		return null;
	}

	return {
		id: chipTransfer.id,
		startedAt: chipTransfer.startedAt,
		transfers: transfers.map((transfer) => ({
			seatIndex: transfer.seatIndex,
			amount: transfer.amount,
			durationMs: transfer.durationMs,
			stepCount: transfer.stepCount,
		})),
	};
}

export function buildPublicPlayerView(player, communityCards, gameState, now = Date.now()) {
	const forceShowdownHoleCards = shouldForceShowdownHoleCards(player, gameState);
	return {
		seatIndex: player.seatIndex,
		seatSlot: player.seatSlot,
		name: player.name,
		chips: player.chips,
		roundBet: player.roundBet,
		folded: player.folded,
		allIn: player.allIn,
		dealer: player.dealer,
		smallBlind: player.smallBlind,
		bigBlind: player.bigBlind,
		publicHoleCards: player.holeCards.map((cardCode, index) =>
			(forceShowdownHoleCards || player.visibleHoleCards[index]) ? cardCode : null
		),
		handStrengthLabel: shouldShowTableHandStrength(player, communityCards, gameState)
			? getPlayerHandStrengthLabel(player, communityCards)
			: "",
		winProbability: player.winProbability,
		showWinProbability: shouldShowTableWinProbability(player, gameState),
		winner: player.isWinner === true,
		actionState: getLivePlayerActionState(player.actionState, now),
		winnerReaction: getLivePlayerWinnerReactionState(player, now),
	};
}

function buildSeatView(player, communityCards, gameState) {
	return {
		seatIndex: player.seatIndex,
		seatSlot: player.seatSlot,
		name: player.name,
		chips: player.chips,
		roundBet: player.roundBet,
		folded: player.folded,
		allIn: player.allIn,
		holeCards: player.holeCards.slice(),
		handStrengthLabel: shouldShowSeatHandStrength(player, communityCards, gameState)
			? getPlayerHandStrengthLabel(player, communityCards)
			: "",
		winProbability: player.winProbability,
		showWinProbability: shouldShowSeatWinProbability(player, gameState),
	};
}

export function buildSyncView(gameState, notifications = [], now = Date.now(), localSeatIndex = null) {
	const communityCards = Array.isArray(gameState?.communityCards)
		? gameState.communityCards.slice()
		: [];
	const players = Array.isArray(gameState?.players) ? gameState.players : [];

	return {
		table: {
			phase: getCurrentPhase(gameState.currentPhaseIndex),
			seatCount: gameState.allPlayers.length,
			pot: gameState.pot,
			activeSeatIndex: gameState.activeSeatIndex,
			communityCards,
			notifications: Array.isArray(notifications) ? notifications.slice() : [],
			playersPublic: players.map((player) =>
				buildPublicPlayerView(player, communityCards, gameState, now)
			),
			chipTransfer: buildPublicChipTransferState(gameState),
		},
		seats: players.filter((player) => !player.isBot && player.seatIndex !== localSeatIndex).map((player) =>
			buildSeatView(player, communityCards, gameState)
		),
		turn: gameState.pendingAction ? { ...gameState.pendingAction } : null,
	};
}
