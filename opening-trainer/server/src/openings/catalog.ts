import { Chess } from 'chess.js';
import { explainWhyMove } from '../analysis/whyMove.js';
import { GM_BLACK_OPENINGS, type CompactGmBlackDef } from './gmBlackCatalog.js';
import type { Difficulty, OpeningCategory, OpeningLine, OpeningMove, PlayerColor } from '../types.js';

interface RawOpeningDef {
  id: string;
  name: string;
  variation: string;
  eco: string;
  recommendedSide: PlayerColor;
  category: OpeningCategory;
  difficulty: Difficulty;
  gmWinRate?: number;
  gmTier?: 'elite' | 'high-win' | 'classic';
  famousGMs?: string[];
  summary: string;
  keyIdeasWhite: string[];
  keyIdeasBlack: string[];
  commonTraps: string[];
  tabiyaPly: number;
  line: Array<[string, string]>; // [SAN, explanation]
}

function compileMoves(line: Array<[string, string]>, openingId: string): OpeningMove[] {
  const chess = new Chess();
  return line.map(([san, comment], idx) => {
    const move = chess.move(san);
    if (!move) {
      throw new Error(`Invalid book move "${san}" at ply ${idx + 1} in opening "${openingId}"`);
    }
    return {
      san: move.san,
      uci: `${move.from}${move.to}${move.promotion ?? ''}`,
      comment,
    };
  });
}

function compileCompactGmBlack(def: CompactGmBlackDef): OpeningLine {
  const chess = new Chess();
  const moves: OpeningMove[] = def.san.map((san, idx) => {
    const fenBefore = chess.fen();
    const move = chess.move(san);
    if (!move) {
      throw new Error(`Invalid GM Black book move "${san}" at ply ${idx + 1} in "${def.id}"`);
    }
    const uci = `${move.from}${move.to}${move.promotion ?? ''}`;
    let comment = def.keyNotes?.[idx];
    if (!comment) {
      const rationale = explainWhyMove({ fenBefore, moveUci: uci });
      comment = rationale.reasons[0] ?? `${rationale.headline}.`;
    }
    return { san: move.san, uci, comment };
  });

  return {
    id: def.id,
    name: def.name,
    variation: def.variation,
    eco: def.eco,
    recommendedSide: 'b',
    category: def.category,
    difficulty: def.difficulty,
    gmWinRate: def.gmWinRate,
    gmTier: def.gmTier,
    famousGMs: def.famousGMs,
    summary: def.summary,
    keyIdeasWhite: [def.whitePlan],
    keyIdeasBlack: [def.blackPlan],
    commonTraps: [def.trap],
    tabiyaPly: Math.min(def.tabiyaPly, moves.length),
    moves,
  };
}

const RAW_OPENINGS: RawOpeningDef[] = [
  {
    id: 'italian-giuoco-piano',
    name: 'Italian Game',
    variation: 'Giuoco Piano (Quiet Game)',
    eco: 'C50',
    recommendedSide: 'w',
    category: 'e4',
    difficulty: 'beginner',
    summary: 'Classical open game focusing on rapid development, central control, and targeting the weak f7 square.',
    keyIdeasWhite: [
      'Build a strong pawn center with c3 and d4 (or slow d3 + Nbd2-f1-g3)',
      'Eye the f7 square with the c4 bishop',
      'Castle early and open lines once pieces are coordinated',
    ],
    keyIdeasBlack: [
      'Develop solidly with Bc5, Nf6, d6, and 0-0',
      'Challenge White’s center with ...d5 or ...a6/...Ba7 to keep the bishop safe',
      'Neutralize pressure on f7 and f5',
    ],
    commonTraps: [
      'Avoid ...Nd4? allowing Nxe5! attacking f7 and winning a pawn if careless',
      'Watch out for Bg5 pins against the f6 knight once Black castles',
    ],
    tabiyaPly: 6,
    line: [
      ['e4', 'Claims the center and opens lines for the queen and light-squared bishop.'],
      ['e5', 'Black mirrors White, fighting directly for central space.'],
      ['Nf3', 'Develops a knight and immediately attacks the undefended e5 pawn.'],
      ['Nc6', 'Defends e5 cleanly while developing toward the center.'],
      ['Bc4', 'The Italian Bishop: targets f7, Black’s weakest square, and prepares kingside castling.'],
      ['Bc5', 'Giuoco Piano: Black mirrors with an active bishop aiming at f2.'],
      ['c3', 'Prepares the central strike d2-d4 while giving the c4 bishop a retreat on b3/c2.'],
      ['Nf6', 'Develops with tempo by counter-attacking White’s e4 pawn.'],
      ['d3', 'Giuoco Pianissimo: solidly protects e4 and opens the c1-bishop while keeping tension.'],
      ['d6', 'Fortifies e5 and frees Black’s light-squared bishop.'],
      ['O-O', 'Tucks the king to safety and brings the rook toward the center.'],
      ['a6', 'Creates a safe retreat on a7 for the c5 bishop if White plays b4 or Na4.'],
    ],
  },
  {
    id: 'italian-two-knights',
    name: 'Italian Game',
    variation: 'Two Knights Defense (Knight Attack)',
    eco: 'C57',
    recommendedSide: 'w',
    category: 'e4',
    difficulty: 'beginner',
    summary: 'Sharp tactical battle where White launches an early assault on f7 with Ng5 and Black counter-attacks in the center.',
    keyIdeasWhite: [
      'Attack f7 immediately with Ng5 forcing Black to know precise theory',
      'Grab the extra pawn on d5 and consolidate your king',
      'Punish ...Nxd5? with the Fried Liver sacrifice Nxf7!',
    ],
    keyIdeasBlack: [
      'Block the bishop diagonal with ...d5 immediately',
      'Play ...Na5! (Polerio Defense) rather than ...Nxd5? to seize initiative for the pawn',
      'Harass White’s bishop and knight with ...h6 and active piece play',
    ],
    commonTraps: [
      'Black playing 5...Nxd5? walks straight into 6. Nxf7! Kxf7 7. Qf3+ (Fried Liver Attack)',
      'White retreating 6. Be2? lets Black equalize comfortably with ...h6',
    ],
    tabiyaPly: 6,
    line: [
      ['e4', 'Stakes central space and frees bishop and queen.'],
      ['e5', 'Symmetric central reply.'],
      ['Nf3', 'Develops and pressures e5.'],
      ['Nc6', 'Defends e5 naturally.'],
      ['Bc4', 'Targets f7 along the a2-g8 diagonal.'],
      ['Nf6', 'Two Knights Defense: counter-attacks e4 immediately instead of ...Bc5.'],
      ['Ng5', 'Aggressive attack on f7 — threatens Nxf7 forking queen and rook.'],
      ['d5', 'The only reliable defense: slams the c4-f7 diagonal shut.'],
      ['exd5', 'Captures the blocking pawn and reopens the attack.'],
      ['Na5', 'The Polerio Defense: avoids the Fried Liver (...Nxd5?) and hits the c4 bishop with tempo.'],
      ['Bb5+', 'Checks the king while keeping the bishop active.'],
      ['c6', 'Forces the exchange of pawns to gain rapid development.'],
      ['dxc6', 'Wins the pawn while challenging Black’s structure.'],
      ['bxc6', 'Recaptures toward the center and hits the b5 bishop.'],
      ['Be2', 'Retreats safely; White is up a clean pawn while Black gets active pieces.'],
    ],
  },
  {
    id: 'italian-evans-gambit',
    name: 'Evans Gambit',
    variation: 'Italian Gambit Main Line',
    eco: 'C51',
    recommendedSide: 'w',
    category: 'gambit',
    difficulty: 'intermediate',
    summary: 'Romantic wing-pawn sacrifice (4. b4!) that gains huge tempos, a booming pawn center, and ferocious kingside attacks.',
    keyIdeasWhite: [
      'Sacrifice the b4 pawn to deflect Black’s bishop and gain tempo with c3 and d4',
      'Open central diagonals for Ba3 and Qb3 to prevent Black from castling',
      'Prioritize piece activity over material',
    ],
    keyIdeasBlack: [
      'Accept the pawn with ...Bxb4 and retreat cleanly to ...Ba5 or ...Be7',
      'Return the extra pawn at the right moment with ...d6 and ...Bb6 to finish development',
    ],
    commonTraps: [
      'After 4...Bxb4 5. c3 Bc5? White gains another tempo with 6. d4! exd4 7. O-O',
      'Greedily taking on c3 without developing lets White launch Qb3 and Ba3',
    ],
    tabiyaPly: 7,
    line: [
      ['e4', 'Claims the center.'],
      ['e5', 'Black replies symmetrically.'],
      ['Nf3', 'Attacks e5.'],
      ['Nc6', 'Defends e5.'],
      ['Bc4', 'Italian development targeting f7.'],
      ['Bc5', 'Classical symmetrical reply.'],
      ['b4', 'The Evans Gambit! Sacrifices a flank pawn to gain massive tempos in the center.'],
      ['Bxb4', 'Black accepts the gambit pawn.'],
      ['c3', 'Gains a free tempo on the bishop while preparing d4.'],
      ['Ba5', 'Best square: pins the c3 pawn and keeps eye on d2-e1.'],
      ['d4', 'Strikes the center immediately, seizing space and opening lines.'],
      ['exd4', 'Black captures to avoid being cramped.'],
      ['O-O', 'Ignores the c3 pawn for lightning development and king safety.'],
      ['d6', 'Opens the light-squared bishop and reinforces e5.'],
      ['cxd4', 'Establishes a massive classical center with huge attacking chances.'],
    ],
  },
  {
    id: 'ruy-lopez-morphy',
    name: 'Ruy Lopez (Spanish Game)',
    variation: 'Morphy Defense (Closed)',
    eco: 'C78',
    recommendedSide: 'w',
    category: 'e4',
    difficulty: 'intermediate',
    summary: 'The king of classical openings: applies lasting strategic pressure on Black’s e5 pawn and c6 knight.',
    keyIdeasWhite: [
      'Maintain long-term tension on e5 with Bb5-a4-b3, Re1, c3, and d4',
      'Reroute the queenside knight via Nbd2-f1-g3 toward the kingside',
      'Build a slow, crushing kingside attack or central breakthrough',
    ],
    keyIdeasBlack: [
      'Kick the bishop with ...a6 and ...b5 to break the pin and gain queenside space',
      'Maintain the e5 strongpoint with ...d6 and ...Be7',
      'Counter on the queenside or prepare the Marshall/central breaks',
    ],
    commonTraps: [
      'Noah’s Ark Trap: White must avoid getting the b3 bishop trapped by ...c5 and ...c4',
      'After 4. Ba4 Nf6 5. O-O, 5...Nxe4 is playable (Open Ruy) — White replies 6. d4!',
    ],
    tabiyaPly: 6,
    line: [
      ['e4', 'Opens central lines.'],
      ['e5', 'Symmetric reply.'],
      ['Nf3', 'Pressures e5.'],
      ['Nc6', 'Defends e5.'],
      ['Bb5', 'The Ruy Lopez: indirectly pressures e5 by threatening the c6 defender.'],
      ['a6', 'Morphy Defense: asks the bishop its intentions right away.'],
      ['Ba4', 'Keeps the bishop on the strong a4-e8 diagonal.'],
      ['Nf6', 'Develops and attacks e4.'],
      ['O-O', 'Defends e4 indirectly (if ...Nxe4, Re1 wins back the pawn with advantage).'],
      ['Be7', 'Prepares castling and breaks any pin along the e-file.'],
      ['Re1', 'Protects e4 solidly, now genuinely threatening Bxc6 and Nxe5.'],
      ['b5', 'Breaks the pin on c6 and expands on the queenside.'],
      ['Bb3', 'Places the bishop on its ideal diagonal aiming at f7.'],
      ['d6', 'Solidifies e5 and prepares ...Na5 or ...O-O.'],
      ['c3', 'Prepares d4 and gives the b3 bishop a safe haven on c2 against ...Na5.'],
    ],
  },
  {
    id: 'ruy-lopez-berlin',
    name: 'Ruy Lopez (Spanish Game)',
    variation: 'Berlin Defense',
    eco: 'C65',
    recommendedSide: 'b',
    category: 'e4',
    difficulty: 'advanced',
    summary: 'Ultra-solid grandmaster defense that challenges e4 immediately and aims for resilient endgame or balanced middlegames.',
    keyIdeasWhite: [
      'Play 4. d3 (Anti-Berlin) for a slow maneuvering battle, or 4. O-O Nxe4 5. d4 for the Berlin Endgame',
      'Exploit Black’s doubled c-pawns in the main endgame',
    ],
    keyIdeasBlack: [
      'Counter-attack e4 on move 3 before playing ...a6',
      'Use the bishop pair and solid pawn structure to neutralize White’s initiative',
    ],
    commonTraps: [
      'In the Anti-Berlin (4. d3 Bc5 5. c3), avoid ...O-O? followed by careless ...d6 allowing Bxc6 and Nxe5',
    ],
    tabiyaPly: 6,
    line: [
      ['e4', 'Claims central space.'],
      ['e5', 'Symmetric central reply.'],
      ['Nf3', 'Attacks e5.'],
      ['Nc6', 'Defends e5.'],
      ['Bb5', 'Applies Spanish pressure on c6.'],
      ['Nf6', 'The Berlin Defense: counter-attacks e4 immediately.'],
      ['d3', 'The modern Anti-Berlin: protects e4 quietly and avoids the queenless Berlin Endgame.'],
      ['Bc5', 'Activates the dark-squared bishop before locking it in with ...d6.'],
      ['c3', 'Prepares b4 or d4 and gives the bishop a retreat square.'],
      ['O-O', 'Safeguards the king early.'],
      ['O-O', 'White castles as well; a deep strategic struggle begins.'],
      ['d6', 'Solidifies e5 and prepares ...a6/...Ba7.'],
    ],
  },
  {
    id: 'scotch-game',
    name: 'Scotch Game',
    variation: 'Classical Variation',
    eco: 'C45',
    recommendedSide: 'w',
    category: 'e4',
    difficulty: 'beginner',
    summary: 'Direct, open-center alternative to the Italian and Ruy Lopez — White blasts open the center on move 3.',
    keyIdeasWhite: [
      'Open the center early with 3. d4 to gain space and active piece play',
      'Place pieces aggressively on e3, c3, and f3 to dominate central squares',
    ],
    keyIdeasBlack: [
      'Must capture 3...exd4 to avoid getting squeezed',
      'Counter-attack immediately with 4...Bc5 or 4...Nf6 targeting e4',
    ],
    commonTraps: [
      'After 4. Nxd4 Bc5 5. Be3 Qf6! Black hits d4 and threatens ...Nge7; White must protect d4 with 6. c3',
    ],
    tabiyaPly: 6,
    line: [
      ['e4', 'Central opening.'],
      ['e5', 'Symmetric reply.'],
      ['Nf3', 'Develops and hits e5.'],
      ['Nc6', 'Defends e5.'],
      ['d4', 'The Scotch Game: immediately challenges Black’s e5 stronghold.'],
      ['exd4', 'Black captures — letting White take on e5 gives White a huge lead.'],
      ['Nxd4', 'Recaptures with a centralized knight and open diagonals.'],
      ['Bc5', 'Classical response: attacks the d4 knight immediately.'],
      ['Be3', 'Defends d4 while threatening Nxc6 followed by Bxc5!'],
      ['Qf6', 'Defends c5 and adds a third attacker to d4.'],
      ['c3', 'Reinforces the d4 knight solidly.'],
      ['Nge7', 'Develops cleanly without blocking the f6 queen.'],
      ['Bc4', 'Develops actively and prepares castling.'],
    ],
  },
  {
    id: 'vienna-gambit',
    name: 'Vienna Game',
    variation: 'Vienna Gambit',
    eco: 'C29',
    recommendedSide: 'w',
    category: 'gambit',
    difficulty: 'intermediate',
    summary: 'Tricky club-crushing opening combining solid development (2. Nc3) with a dangerous f4 kingside strike.',
    keyIdeasWhite: [
      'Delay Nf3 to prepare a crushing f2-f4 break',
      'Punish 3...exf4? with 4. e5! kicking the f6 knight awkwardly',
      'Dominate the f-file after castling',
    ],
    keyIdeasBlack: [
      'Never accept 3...exf4? — counter in the center with 3...d5! immediately',
      'Use central counterplay to neutralize White’s kingside ambitions',
    ],
    commonTraps: [
      '3...exf4? 4. e5! leaves Black’s knight with no good squares (4...Qe7 5. Qe2 Ng8 6. Nf3)',
    ],
    tabiyaPly: 5,
    line: [
      ['e4', 'Claims center.'],
      ['e5', 'Symmetric reply.'],
      ['Nc3', 'The Vienna Game: defends e4 and keeps the f-pawn unobstructed.'],
      ['Nf6', 'Black’s most principled reply, attacking e4.'],
      ['f4', 'The Vienna Gambit: challenges e5 and opens the f-file.'],
      ['d5', 'The critical refutation of accepting: strikes back in the center!'],
      ['fxe5', 'Captures e5 and attacks the f6 knight.'],
      ['Nxe4', 'Black centralizes the knight with active play.'],
      ['Nf3', 'Develops and stops ...Qh4+.'],
      ['Be7', 'Prepares castling and keeps the position solid.'],
      ['d4', 'Claims strong central pawns.'],
      ['O-O', 'Black completes kingside safety.'],
    ],
  },
  {
    id: 'sicilian-najdorf',
    name: 'Sicilian Defense',
    variation: 'Najdorf Variation',
    eco: 'B90',
    recommendedSide: 'b',
    category: 'e4',
    difficulty: 'advanced',
    summary: 'The sharpest, most respected fighting defense against 1. e4 — asymmetric imbalance with huge counter-attacking potential.',
    keyIdeasWhite: [
      'Launch aggressive kingside attacks with Be3, f3, Qd2, O-O-O (English Attack) or Bg5',
      'Control the d5 outpost and punish slow play by Black',
    ],
    keyIdeasBlack: [
      'Trade a flank c-pawn for White’s central d-pawn for an extra central pawn',
      'Play 5...a6! stopping Bb5+/Nb5 and preparing queenside expansion with ...b5 and ...e5',
      'Generate fierce counterplay along the half-open c-file',
    ],
    commonTraps: [
      'Playing ...e5 too early without ...a6 allows Bb5+ or Nb5 hitting d6',
      'Watch out for Nd5 sacrifices when Black’s king stays in the center',
    ],
    tabiyaPly: 10,
    line: [
      ['e4', 'White opens in the center.'],
      ['c5', 'The Sicilian Defense: fights for d4 asymmetrically, aiming for an imbalanced battle.'],
      ['Nf3', 'Prepares d4 to open the center.'],
      ['d6', 'Controls e5 and keeps options flexible.'],
      ['d4', 'Open Sicilian: challenges c5 directly.'],
      ['cxd4', 'Trades a wing pawn for a central pawn and opens the c-file.'],
      ['Nxd4', 'Recaptures with a dominant central knight.'],
      ['Nf6', 'Develops and attacks e4 immediately.'],
      ['Nc3', 'Defends e4 and develops naturally.'],
      ['a6', 'The iconic Najdorf move: denies b5 to White’s pieces and prepares ...e5 and ...b5.'],
      ['Be3', 'English Attack setup: supports d4 and prepares f3, Qd2, and O-O-O.'],
      ['e5', 'Seizes central space and kicks the d4 knight (accepting a backward d6 pawn for dynamic play).'],
      ['Nb3', 'Retreats the knight while keeping eyes on d5 and c5.'],
      ['Be6', 'Controls d5 and develops cleanly.'],
    ],
  },
  {
    id: 'sicilian-dragon',
    name: 'Sicilian Defense',
    variation: 'Dragon Variation',
    eco: 'B70',
    recommendedSide: 'b',
    category: 'e4',
    difficulty: 'intermediate',
    summary: 'Fire-breathing fianchetto Sicilian where Black’s g7 bishop slices across the entire board in opposite-side castling races.',
    keyIdeasWhite: [
      'Yugoslav Attack (Be3, f3, Qd2, O-O-O, h4-h5) to rip open the h-file',
      'Trade off Black’s dark-squared Dragon bishop with Bh6',
    ],
    keyIdeasBlack: [
      'Fianchetto the bishop on g7 to dominate the long dark diagonal',
      'Race on the queenside with ...Rc8, ...Qa5, ...Ne5-c4, and exchange sacrifices ...Rxc3!',
    ],
    commonTraps: [
      'If Black castles slowly or neglects the c-file, White’s h4-h5-Bh6 checkmates swiftly',
    ],
    tabiyaPly: 10,
    line: [
      ['e4', 'Opens the center.'],
      ['c5', 'Sicilian asymmetric counter.'],
      ['Nf3', 'Prepares d4.'],
      ['d6', 'Controls e5.'],
      ['d4', 'Open Sicilian.'],
      ['cxd4', 'Opens the c-file.'],
      ['Nxd4', 'Centralizes the knight.'],
      ['Nf6', 'Hits e4.'],
      ['Nc3', 'Defends e4.'],
      ['g6', 'The Dragon: prepares to unleash the monster bishop on g7.'],
      ['Be3', 'Starts the Yugoslav Attack setup.'],
      ['Bg7', 'Completes the Dragon fianchetto aiming straight at b2 and d4.'],
      ['f3', 'Blunts ...Ng4 and supports g4 later.'],
      ['O-O', 'Black castles and prepares counterplay on the queenside.'],
      ['Qd2', 'Connects queen and bishop for Bh6 and prepares O-O-O.'],
      ['Nc6', 'Develops and challenges the d4 knight.'],
    ],
  },
  {
    id: 'sicilian-alapin',
    name: 'Sicilian Defense',
    variation: 'Alapin Variation (2. c3)',
    eco: 'B22',
    recommendedSide: 'w',
    category: 'e4',
    difficulty: 'beginner',
    summary: 'Practical, low-theory weapon for White against the Sicilian, aiming to build an ideal e4+d4 pawn center.',
    keyIdeasWhite: [
      'Play 2. c3 to support d4 with a pawn rather than a piece',
      'Enjoy simple, active piece development and isolated-queen-pawn attacking chances',
    ],
    keyIdeasBlack: [
      'Strike back immediately with 2...Nf6 or 2...d5 so White doesn’t get a free center',
    ],
    commonTraps: [
      '2...d5 3. exd5 Qxd5 4. d4 Nc6 5. Nf3 Bg4 gives Black smooth activity if White plays passively',
    ],
    tabiyaPly: 6,
    line: [
      ['e4', 'Claims center.'],
      ['c5', 'Sicilian Defense.'],
      ['c3', 'The Alapin: prepares 3. d4 to build a full pawn center.'],
      ['Nf6', 'Black’s sharpest reply, immediately hitting e4.'],
      ['e5', 'Gains space and forces the knight to move.'],
      ['Nd5', 'Centralizes the knight safely.'],
      ['d4', 'Establishes a strong pawn presence in the center.'],
      ['cxd4', 'Black challenges the center right away.'],
      ['Nf3', 'Develops before recapturing on d4 (if ...dxc3 White gets a huge lead in development).'],
      ['Nc6', 'Develops and puts pressure on e5.'],
      ['cxd4', 'Recaptures cleanly with an active, space-rich position.'],
      ['d6', 'Undermines White’s e5 pawn.'],
    ],
  },
  {
    id: 'french-advance',
    name: 'French Defense',
    variation: 'Advance Variation',
    eco: 'C02',
    recommendedSide: 'b',
    category: 'e4',
    difficulty: 'beginner',
    summary: 'Strategic pawn-chain battle where White grabs kingside space and Black systematically undermines the d4 base.',
    keyIdeasWhite: [
      'Keep the d4-e5 pawn chain intact with c3, Nf3, and Bd3',
      'Use extra kingside space to build an attack',
    ],
    keyIdeasBlack: [
      'Attack the base of the pawn chain immediately with ...c5, ...Nc6, and ...Qb6',
      'Later challenge the head of the chain with ...f6',
    ],
    commonTraps: [
      'Famous Milner-Barry Trap: After 5...Qb6 6. Bd3?! cxd4 7. cxd4 Nxd4?? 8. Nxd4 Qxd4?? 9. Bb5+ wins Black’s queen!',
    ],
    tabiyaPly: 6,
    line: [
      ['e4', 'Claims central space.'],
      ['e6', 'The French Defense: solid, preparing ...d5 with full support.'],
      ['d4', 'White takes the full center.'],
      ['d5', 'Challenges e4 immediately.'],
      ['e5', 'Advance Variation: locks the center and claims kingside space.'],
      ['c5', 'Immediate counter-strike against the base of White’s pawn chain (d4).'],
      ['c3', 'Reinforces d4 so White can recapture with a pawn.'],
      ['Nc6', 'Adds another attacker to d4.'],
      ['Nf3', 'Develops and supports d4.'],
      ['Qb6', 'Pressures both d4 and b2 simultaneously!'],
      ['a3', 'Prevents ...Bb4 and prepares b4 queenside expansion.'],
      ['c4', 'Closes the queenside and fixes weaknesses on b3/d3.'],
    ],
  },
  {
    id: 'caro-kann-classical',
    name: 'Caro-Kann Defense',
    variation: 'Classical Variation',
    eco: 'B18',
    recommendedSide: 'b',
    category: 'e4',
    difficulty: 'beginner',
    summary: 'Rock-solid defense that fights for d5 like the French, without trapping the light-squared c8 bishop.',
    keyIdeasWhite: [
      'Gain central space and hunt down Black’s light-squared bishop with Ng3/h4',
      'Exploit slight development lead before Black castles',
    ],
    keyIdeasBlack: [
      'Develop the c8 bishop outside the pawn chain to f5 BEFORE playing ...e6',
      'Maintain an ultra-healthy pawn structure with great endgame prospects',
    ],
    commonTraps: [
      'Beware the smothered mate trap: 4...Nd7? 5. Qe2 Ngf6?? 6. Nd6#!',
    ],
    tabiyaPly: 8,
    line: [
      ['e4', 'Claims central space.'],
      ['c6', 'Caro-Kann: prepares ...d5 while keeping the c8-h3 diagonal open.'],
      ['d4', 'Takes the center.'],
      ['d5', 'Challenges e4 cleanly.'],
      ['Nc3', 'Defends e4 while developing.'],
      ['dxe4', 'Clarifies central tension.'],
      ['Nxe4', 'Recaptures with an active centralized knight.'],
      ['Bf5', 'Classical Variation: develops the light-squared bishop outside the pawn chain with tempo!'],
      ['Ng3', 'Chases the bishop and prepares h4.'],
      ['Bg6', 'Keeps the bishop on the strong b1-h7 diagonal.'],
      ['h4', 'Threatens h5 trapping the bishop!'],
      ['h6', 'Creates a crucial escape square on h7 for the g6 bishop.'],
      ['Nf3', 'Develops toward the center and controls e5.'],
      ['Nd7', 'Develops cleanly, covering e5 and preparing ...Ngf6 and ...e6.'],
    ],
  },
  {
    id: 'scandinavian-main',
    name: 'Scandinavian Defense',
    variation: 'Qa5 Main Line',
    eco: 'B01',
    recommendedSide: 'b',
    category: 'e4',
    difficulty: 'beginner',
    summary: 'Immediate central confrontation on move 1 that leads to clear, easy-to-learn pawn structures.',
    keyIdeasWhite: [
      'Gain tempos against Black’s early queen with Nc3, Bd2, and rapid development',
      'Build a space advantage in the center',
    ],
    keyIdeasBlack: [
      'Tuck the queen safely on a5 (and later c7) while building a Caro-Kann-like ...c6/...e6 fortress',
      'Develop the light-squared bishop to f5 or g4 before playing ...e6',
    ],
    commonTraps: [
      'Don’t leave the a5 queen exposed to Bd2 + Nd5 discovered attacks!',
    ],
    tabiyaPly: 6,
    line: [
      ['e4', 'Claims center.'],
      ['d5', 'The Scandinavian: challenges e4 immediately on move 1.'],
      ['exd5', 'Best response — captures the central pawn.'],
      ['Qxd5', 'Recaptures immediately, bringing the queen out early.'],
      ['Nc3', 'Develops with gain of tempo on Black’s queen.'],
      ['Qa5', 'Classic retreat: pins the knight when d4 is played and stays active.'],
      ['d4', 'Claims central space and frees the c1 bishop.'],
      ['Nf6', 'Develops naturally and controls e4/d5.'],
      ['Nf3', 'Solid development.'],
      ['c6', 'Gives the queen a retreat square on c7 and blunts Nd5 ideas.'],
      ['Bc4', 'Develops actively aiming at f7.'],
      ['Bf5', 'Gets the bishop outside the pawn chain before playing ...e6.'],
    ],
  },
  {
    id: 'queens-gambit-declined',
    name: "Queen's Gambit",
    variation: "Queen's Gambit Declined (Orthodox)",
    eco: 'D37',
    recommendedSide: 'w',
    category: 'd4',
    difficulty: 'beginner',
    summary: 'Timeless strategic masterpiece where White offers a wing pawn (2. c4) to dominate the center.',
    keyIdeasWhite: [
      'Apply pressure on d5 with Nc3, Bg5, and cxd5',
      'Launch a minority attack on the queenside (b4-b5) or central break e4',
    ],
    keyIdeasBlack: [
      'Maintain a rock-solid foothold on d5 with ...e6 and ...Nf6',
      'Free the light-squared c8 bishop later via ...c5 or ...e5 breaks',
    ],
    commonTraps: [
      'Elephant Trap: After 4. Bg5 Nbd7 5. cxd5 exd5 6. Nxd5?? Nxd5! 7. Bxd8 Bb4+ wins a full piece for Black!',
    ],
    tabiyaPly: 6,
    line: [
      ['d4', 'Claims central space with a protected pawn.'],
      ['d5', 'Black claims an equal share of the center.'],
      ['c4', 'The Queen’s Gambit: attacks Black’s d5 pawn with a flank pawn.'],
      ['e6', 'Queen’s Gambit Declined: defends d5 solidly with a pawn.'],
      ['Nc3', 'Increases pressure on d5 and controls e4.'],
      ['Nf6', 'Reinforces d5 and develops toward the center.'],
      ['Bg5', 'Pins the f6 knight, undermining Black’s defense of d5.'],
      ['Be7', 'Breaks the pin and prepares castling.'],
      ['e3', 'Protects c4 and opens the f1 bishop.'],
      ['O-O', 'Black completes kingside safety.'],
      ['Nf3', 'Develops the final minor piece cleanly.'],
      ['h6', 'Asks the g5 bishop its intentions.'],
      ['Bh4', 'Keeps the pin alive along the h4-d8 diagonal.'],
    ],
  },
  {
    id: 'queens-gambit-accepted',
    name: "Queen's Gambit",
    variation: "Queen's Gambit Accepted",
    eco: 'D20',
    recommendedSide: 'w',
    category: 'd4',
    difficulty: 'beginner',
    summary: 'Dynamic response where Black takes on c4 temporarily to get quick piece play and a free ...c5 break.',
    keyIdeasWhite: [
      'Seize the center with e3/e4 and regain the c4 pawn effortlessly',
      'Punish Black if they try to cling to c4 with ...b5?',
    ],
    keyIdeasBlack: [
      'Never cling greedily to c4 — give it back and counter-strike White’s center with ...c5!',
    ],
    commonTraps: [
      'Trying to hold the pawn with 3. e3 b5? 4. a4 c6 5. axb5 cxb5?? 6. Qf3! wins Black’s a8 rook!',
    ],
    tabiyaPly: 5,
    line: [
      ['d4', 'Claims the center.'],
      ['d5', 'Symmetric reply.'],
      ['c4', 'Queen’s Gambit.'],
      ['dxc4', 'Accepted: Black concedes the center briefly to activate pieces quickly.'],
      ['Nf3', 'Prevents ...e5 and develops smoothly.'],
      ['Nf6', 'Develops and eyes e4.'],
      ['e3', 'Prepares to recapture the c4 pawn immediately with the bishop.'],
      ['e6', 'Solidifies and opens the f8 bishop.'],
      ['Bxc4', 'Regains the pawn with a dominant central position.'],
      ['c5', 'Black’s key equalizing break against White’s d4 center.'],
      ['O-O', 'Castles early while keeping active piece play.'],
      ['a6', 'Prepares ...b5 and ...Bb7 queenside counterplay.'],
    ],
  },
  {
    id: 'queens-gambit-slav',
    name: "Queen's Gambit",
    variation: 'Slav Defense',
    eco: 'D15',
    recommendedSide: 'b',
    category: 'd4',
    difficulty: 'intermediate',
    summary: 'Tough, dependable defense to 1. d4 c4 that supports d5 with ...c6 so Black’s c8 bishop stays free.',
    keyIdeasWhite: [
      'Maintain central pressure and punish premature ...Bf5 moves with Qb3 hitting b7',
    ],
    keyIdeasBlack: [
      'Support d5 with ...c6 without blocking the c8 bishop',
      'Capture ...dxc4 at the right moment and place the bishop actively on f5',
    ],
    commonTraps: [
      'Playing 3...Bf5? immediately lets White strike with 4. cxd5 cxd5 5. Qb3! attacking b7 and d5 simultaneously',
    ],
    tabiyaPly: 6,
    line: [
      ['d4', 'Central opening.'],
      ['d5', 'Symmetric center.'],
      ['c4', 'Queen’s Gambit.'],
      ['c6', 'Slav Defense: protects d5 while keeping the c8-h3 diagonal open!'],
      ['Nf3', 'Develops naturally without committing Nc3 yet.'],
      ['Nf6', 'Develops and reinforces d5.'],
      ['Nc3', 'Adds pressure on d5.'],
      ['dxc4', 'Main Line Slav: takes c4 now that White’s knight is committed to c3.'],
      ['a4', 'Stops Black from holding the pawn with ...b5.'],
      ['Bf5', 'Develops the light-squared bishop actively outside the pawn chain!'],
      ['e3', 'Prepares Bxc4 to recover the pawn.'],
      ['e6', 'Closes the chain safely now that the bishop is out.'],
      ['Bxc4', 'Regains the pawn with balanced, rich play for both sides.'],
    ],
  },
  {
    id: 'london-system',
    name: 'London System',
    variation: 'Classical Pyramid Setup',
    eco: 'D02',
    recommendedSide: 'w',
    category: 'd4',
    difficulty: 'beginner',
    summary: 'Reliable, universal system for White featuring Bf4, e3, c3, Nd2, and Bd3 — low theory, strong kingside attacks.',
    keyIdeasWhite: [
      'Build the rock-solid d4-e3-c3 triangle with the dark-squared bishop active on f4',
      'Plant a monster knight on e5 and attack on the kingside',
    ],
    keyIdeasBlack: [
      'Challenge White’s setup early with ...c5 and ...Qb6 hitting b2',
      'Trade off White’s strong London bishop with ...Bd6',
    ],
    commonTraps: [
      'If Black plays ...Qb6 attacking b2, White can often ignore b2 or play Qb3 depending on tactics — never blunder b2 without checking!',
    ],
    tabiyaPly: 6,
    line: [
      ['d4', 'Claims central space.'],
      ['d5', 'Black replies symmetrically.'],
      ['Bf4', 'The signature London move: develops the dark-squared bishop BEFORE playing e3.'],
      ['Nf6', 'Natural development controlling e4.'],
      ['e3', 'Builds the solid central foundation and opens the f1 bishop.'],
      ['c5', 'Black’s most principled challenge to the London center.'],
      ['c3', 'Completes the London pawn pyramid, keeping d4 rock-solid.'],
      ['Nc6', 'Develops and puts pressure on d4.'],
      ['Nd2', 'Flexible knight development that supports e4 and avoids blocking the c-pawn.'],
      ['e6', 'Solidifies d5 and frees the f8 bishop.'],
      ['Ngf3', 'Controls the crucial e5 outpost.'],
      ['Bd6', 'Challenges White’s prized f4 bishop.'],
      ['Bg3', 'Maintains tension — if ...Bxg3 hxg3, White gets a semi-open h-file!'],
    ],
  },
  {
    id: 'kings-indian-classical',
    name: "King's Indian Defense",
    variation: 'Classical Variation',
    eco: 'E92',
    recommendedSide: 'b',
    category: 'd4',
    difficulty: 'intermediate',
    summary: 'Hypermodern counter-attacking masterpiece: Black lets White build a big center, then blows it up with ...e5 and a kingside pawn storm.',
    keyIdeasWhite: [
      'Claim a big pawn center (d4-e4-c4) and expand rapidly on the queenside with c5',
      'Watch out for Black’s kingside mating attack once the center locks',
    ],
    keyIdeasBlack: [
      'Fianchetto on g7 and castle swiftly before striking the center with ...e5',
      'After d5 locks the center, launch ...f5, ...Nf6-d7-f6, ...g5-g4 for a devastating kingside attack!',
    ],
    commonTraps: [
      'Leaving the e5 break too late allows White to crush the queenside unopposed',
    ],
    tabiyaPly: 10,
    line: [
      ['d4', 'White claims central space.'],
      ['Nf6', 'Hypermodern control over e4 and d5.'],
      ['c4', 'Expands in the center.'],
      ['g6', 'Prepares the powerful King’s Indian bishop on g7.'],
      ['Nc3', 'Prepares e4 for a full central presence.'],
      ['Bg7', 'Completes the fianchetto, aiming straight down the long diagonal.'],
      ['e4', 'White takes the entire center.'],
      ['d6', 'Prevents e5 and prepares Black’s own ...e5 counter-strike.'],
      ['Nf3', 'Classical development.'],
      ['O-O', 'King safety first before opening hostilities.'],
      ['Be2', 'Prepares castling cleanly.'],
      ['e5', 'The thematic King’s Indian strike! Challenges d4 directly.'],
      ['O-O', 'White castles, keeping central tension.'],
      ['Nc6', 'Pressures d4, forcing White to decide whether to close the center with d5.'],
      ['d5', 'Locks the center — the classic race begins (White queenside vs Black kingside).'],
      ['Ne7', 'Reroutes the knight to support the upcoming ...f5 storm!'],
    ],
  },
  {
    id: 'nimzo-indian-rubinstein',
    name: 'Nimzo-Indian Defense',
    variation: 'Rubinstein System',
    eco: 'E46',
    recommendedSide: 'b',
    category: 'd4',
    difficulty: 'advanced',
    summary: 'World-champion favorite: Black immediately pins the c3 knight to control e4 and damage White’s pawn structure.',
    keyIdeasWhite: [
      'Fight for the bishop pair and central e4 break with e3, Bd3, Nge2, and f3',
    ],
    keyIdeasBlack: [
      'Control e4 firmly with ...Bb4 and ...Nf6, often doubling White’s c-pawns with ...Bxc3+',
      'Target the doubled c4 pawn and strike the center with ...c5 and ...d5',
    ],
    commonTraps: [
      'Avoid allowing White a free e4 steamroller without central counterplay (...c5 or ...d5)',
    ],
    tabiyaPly: 6,
    line: [
      ['d4', 'Claims center.'],
      ['Nf6', 'Controls e4 and d5.'],
      ['c4', 'Expands queenside space.'],
      ['e6', 'Opens the dark-squared bishop toward b4.'],
      ['Nc3', 'Develops and eyes e4.'],
      ['Bb4', 'The Nimzo-Indian! Pins the knight, preventing e4 and threatening doubled c-pawns.'],
      ['e3', 'Rubinstein System: solid, flexible development preparing Bd3 and Nge2.'],
      ['O-O', 'Black castles early and keeps options open.'],
      ['Bd3', 'Develops toward the kingside and eyes h7.'],
      ['d5', 'Claims central space before White can play e4.'],
      ['Nf3', 'Develops and supports d4/e5.'],
      ['c5', 'Attacks d4 and creates rich central tension.'],
    ],
  },
  {
    id: 'english-four-knights',
    name: 'English Opening',
    variation: 'Four Knights Variation',
    eco: 'A28',
    recommendedSide: 'w',
    category: 'flank',
    difficulty: 'intermediate',
    summary: 'Flexible flank opening (1. c4) fighting for d5 from the side — often plays like a Reversed Sicilian with an extra tempo.',
    keyIdeasWhite: [
      'Dominate the d5 square with Nc3, g3, and Bg2',
      'Expand on the queenside with Rb1 and b4, or strike with d4 at the right moment',
    ],
    keyIdeasBlack: [
      'Play 1...e5 to claim central space and meet White’s flank play with active pieces',
      'Watch out for White’s d4 central break',
    ],
    commonTraps: [
      'If Black plays mechanically, White’s g2 bishop can become a monster along the long diagonal',
    ],
    tabiyaPly: 6,
    line: [
      ['c4', 'The English Opening: controls d5 asymmetrically from the flank.'],
      ['e5', 'Black claims central space — a Reversed Sicilian!'],
      ['Nc3', 'Increases control over d5 and e4.'],
      ['Nf6', 'Develops and eyes d5.'],
      ['Nf3', 'Pressures e5 right away.'],
      ['Nc6', 'Four Knights: defends e5 naturally.'],
      ['g3', 'Prepares the mighty fianchetto bishop on g2.'],
      ['d5', 'Black breaks in the center before White consolidates.'],
      ['cxd5', 'Trades flank pawn for central pawn.'],
      ['Nxd5', 'Recaptures cleanly in the center.'],
      ['Bg2', 'Activates the bishop down the h1-a8 diagonal with pressure on d5.'],
      ['Nb6', 'Retreats safely while keeping control over c4 and d5.'],
    ],
  },
];

const CORE_OPENINGS: OpeningLine[] = RAW_OPENINGS.map((raw) => ({
  id: raw.id,
  name: raw.name,
  variation: raw.variation,
  eco: raw.eco,
  recommendedSide: raw.recommendedSide,
  category: raw.category,
  difficulty: raw.difficulty,
  gmWinRate: raw.gmWinRate ?? (raw.recommendedSide === 'b' ? 54 : 56),
  gmTier: raw.gmTier ?? 'elite',
  famousGMs: raw.famousGMs ?? ['Magnus Carlsen', 'Garry Kasparov', 'Fabiano Caruana'],
  summary: raw.summary,
  keyIdeasWhite: raw.keyIdeasWhite,
  keyIdeasBlack: raw.keyIdeasBlack,
  commonTraps: raw.commonTraps,
  tabiyaPly: raw.tabiyaPly,
  moves: compileMoves(raw.line, raw.id),
}));

export const OPENING_CATALOG: OpeningLine[] = [
  ...CORE_OPENINGS,
  ...GM_BLACK_OPENINGS.map(compileCompactGmBlack),
];

export function getOpeningById(id: string): OpeningLine | undefined {
  return OPENING_CATALOG.find((o) => o.id === id);
}

/**
 * Given a move history in UCI notation, finds the best matching book move in the specified
 * opening (if still on that line) or across the entire catalog.
 */
export function getBookMoveForOpening(
  openingId: string | undefined,
  movesUci: string[],
): { move: OpeningMove; opening: OpeningLine; plyIndex: number } | null {
  const ply = movesUci.length;

  if (openingId) {
    const opening = getOpeningById(openingId);
    if (opening && ply < opening.moves.length) {
      const matchesPrefix = movesUci.every((m, idx) => opening.moves[idx]?.uci === m);
      if (matchesPrefix) {
        return { move: opening.moves[ply], opening, plyIndex: ply };
      }
    }
  }

  return null;
}

/**
 * Checks whether `playedUci` at position `movesUciBefore` is a known book move in either
 * the chosen opening or any catalog opening matching the prefix.
 */
export function findMatchingBookMove(
  movesUciBefore: string[],
  playedUci: string,
  preferredOpeningId?: string,
): { opening: OpeningLine; move: OpeningMove; isPreferredLine: boolean } | null {
  const ply = movesUciBefore.length;

  if (preferredOpeningId) {
    const preferred = getOpeningById(preferredOpeningId);
    if (preferred && ply < preferred.moves.length) {
      const prefixOk = movesUciBefore.every((m, idx) => preferred.moves[idx]?.uci === m);
      if (prefixOk && preferred.moves[ply].uci === playedUci) {
        return { opening: preferred, move: preferred.moves[ply], isPreferredLine: true };
      }
    }
  }

  for (const opening of OPENING_CATALOG) {
    if (ply >= opening.moves.length) continue;
    const prefixOk = movesUciBefore.every((m, idx) => opening.moves[idx]?.uci === m);
    if (prefixOk && opening.moves[ply].uci === playedUci) {
      return { opening, move: opening.moves[ply], isPreferredLine: opening.id === preferredOpeningId };
    }
  }

  return null;
}

/**
 * Detects the deepest matching opening in the catalog for a game's UCI move sequence.
 */
export function detectCatalogOpening(movesUci: string[]): OpeningLine | null {
  let bestMatch: OpeningLine | null = null;
  let bestDepth = 0;

  for (const opening of OPENING_CATALOG) {
    let matched = 0;
    const limit = Math.min(movesUci.length, opening.moves.length);
    for (let i = 0; i < limit; i++) {
      if (opening.moves[i].uci === movesUci[i]) {
        matched++;
      } else {
        break;
      }
    }
    if (matched >= 4 && matched > bestDepth) {
      bestDepth = matched;
      bestMatch = opening;
    }
  }

  return bestMatch;
}

/**
 * Matches a Chess.com ECO code or opening name string to our catalog if possible.
 */
export function matchCatalogByEcoOrName(eco: string, openingName: string, movesUci?: string[]): OpeningLine | undefined {
  if (movesUci && movesUci.length >= 4) {
    const byMoves = detectCatalogOpening(movesUci);
    if (byMoves) return byMoves;
  }

  const lower = openingName.toLowerCase();
  const byName = OPENING_CATALOG.find(
    (o) =>
      lower.includes(o.name.toLowerCase()) ||
      lower.includes(o.variation.toLowerCase().split('(')[0].trim()),
  );
  if (byName) return byName;

  if (eco) {
    const exactEco = OPENING_CATALOG.find((o) => o.eco === eco);
    if (exactEco) return exactEco;
    const ecoPrefix = eco.slice(0, 2);
    return OPENING_CATALOG.find((o) => o.eco.startsWith(ecoPrefix));
  }
  return undefined;
}
