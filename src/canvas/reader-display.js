// SF Display at opsz 28. The Chrome samples in reader-kern miss some of its smaller advances.
// Keep each face in its own font units until all 81 contributions have been summed. In each row
// subtract the largest negative GPOS adjustment for any follower in the group, never a positive one.
// Thus the bound holds for mixed sequences as well as repeated pairs, including the unkerned last glyph.
//
// Advances in ASCII order, then thin, hair and narrow no-break spaces (use thin for the latter).
// Rows by follower: space, fijlr, remaining lowercase, other, acdegoq, s, t. Splitting round letters,
// s and t keeps their distinct kerning from needlessly narrowing ordinary text. The final row
// handles identical neighbours separately (only underscore and italic s contract). Each number is a
// deduction in font units for the preceding characters listed next to it. Verified against the
// portable font extract in reader-type.test.mjs. No calibration for other optical sizes here.

/** @param {number[]} widths @param {Record<number, string>[]} groups */
function face(widths, groups) {
  return groups.map(group => {
    const advances = new Uint16Array(widths);
    for (const [amount, letters] of Object.entries(group)) {
      for (const c of letters) advances[c.charCodeAt(0) - 32] -= +amount;
    }
    return advances;
  });
}

const faces = [
  face([ // regular, zero 1242
    420, 546, 826, 1238, 1238, 1655, 1370, 520, 660, 660, 820, 1238, 440, 878,
    440, 572, 1242, 908, 1159, 1212, 1238, 1198, 1264, 1120, 1228, 1264, 440, 440,
    1238, 1238, 1238, 1002, 1791, 1301, 1238, 1405, 1390, 1131, 1081, 1447, 1432, 460,
    1014, 1230, 1074, 1702, 1432, 1498, 1183, 1498, 1227, 1215, 1190, 1426, 1292, 1892,
    1300, 1254, 1263, 660, 572, 660, 1238, 1079, 1024, 1028, 1134, 1026, 1134, 1049,
    622, 1124, 1104, 422, 420, 994, 418, 1645, 1079, 1087, 1125, 1124, 631, 953,
    617, 1079, 989, 1465, 959, 996, 958, 660, 442, 660, 1238, 210, 105, 210,
  ], [
    { 100: ",." },
    { 10: "z", 30: "W", 50: "V", 120: "Y", 230: "T" },
    { 10: "ahmnz", 20: "DOPQ", 30: "7KW}", 40: "+-=Xe", 60: "F", 70: "bop", 80: ">AV", 90: "\\", 100: "L",
      140: "Y", 150: ",.", 260: "T" },
    { 20: "4", 40: "38RS", 50: "12ij", 60: "Z", 70: "09C", 80: "?JUt", 90: "/f", 100: "X", 120: "=@_",
      130: "cgq", 140: "KW", 150: "+-:;DOQ\\", 160: "&", 170: "kr", 180: "7>Y", 190: "*,.FV^", 200: "\"'PTw",
      210: "A", 220: "Lu", 240: "vy", 250: "bopz", 260: "ahmnx", 270: "es" },
    { 20: "AJRUZwx", 30: "HILMNt", 40: "\"'vyz", 50: "\\kr", 60: ",.7<K_", 70: "FX", 90: "P", 100: "f", 140: "W",
      150: "V", 200: "Y", 270: "T" },
    { 10: "DOQ", 20: "JU_", 30: "FKX", 40: "k", 50: "7P", 100: "W", 120: "V", 200: "Y", 270: "T" },
    { 50: "AL", 90: ",." },
    { 30: "_" },
  ]),
  face([ // semibold, zero 1309
    410, 614, 897, 1284, 1296, 1767, 1415, 542, 741, 741, 887, 1296, 475, 895,
    475, 604, 1309, 958, 1210, 1264, 1297, 1253, 1312, 1154, 1295, 1312, 475, 475,
    1296, 1296, 1296, 1063, 1809, 1379, 1286, 1441, 1419, 1159, 1109, 1475, 1473, 515,
    1100, 1302, 1099, 1743, 1453, 1527, 1237, 1526, 1283, 1267, 1218, 1441, 1357, 1949,
    1369, 1326, 1282, 741, 604, 741, 1296, 1146, 1024, 1090, 1193, 1086, 1191, 1107,
    693, 1184, 1166, 469, 468, 1066, 470, 1727, 1146, 1144, 1185, 1184, 707, 1020,
    691, 1146, 1051, 1567, 1040, 1068, 1009, 741, 477, 741, 1296, 205, 103, 205,
  ], [
    { 113: ",." },
    { 7: "Lz", 10: ",.=\\", 13: "A", 37: "W", 50: "V", 110: "Y", 167: "T" },
    { 3: "s", 7: "358achmnz", 10: "&Z", 13: "4P", 17: "DOQ", 20: "7}", 40: "+-=FWe", 47: "KX", 67: ">",
      73: "Vbop", 80: "\\", 90: "A", 100: "L", 137: "Y", 140: ",.", 173: "T" },
    { 7: "dl", 13: "5", 20: "4BE", 27: "6G", 33: "12", 43: "ij", 50: "38Z", 60: "Ct", 63: "RS", 73: "JUf",
      77: "09?", 90: "/", 93: "gq", 97: "X", 100: "=@", 110: ":;", 117: "r", 120: "DOQ", 123: "K",
      133: "+-W\\_kw", 137: "&", 140: ">c", 147: "*^", 160: "uvy", 163: "F", 167: "z", 173: "\"'Vx", 180: ",.",
      187: "7", 193: "Y", 197: "AT", 200: "P", 220: "L", 223: "s", 227: "ahmn", 233: "bop", 247: "e" },
    { 3: "CDEOQ", 7: "/G", 10: "&=", 13: "?", 20: "JLUZt", 25: "HIMN", 27: "\"'R\\xz", 30: "w", 33: "A",
      38: "vy", 40: "<r", 47: "7", 50: ",.k", 53: "F", 60: "_", 67: "K", 77: "PX", 83: "f", 137: "W", 143: "V",
      210: "Y", 253: "T" },
    { 3: "vwxy", 7: "ADOQR", 10: "=", 20: "JU_", 27: "Fk", 30: "K", 37: "P", 40: "X", 47: "7", 100: "W",
      117: "V", 203: "Y", 223: "T" },
    { 7: "4W", 10: "&VY", 13: "X", 20: "K", 60: "L", 63: "A", 93: ",." },
    { 30: "_" },
  ]),
  face([ // bold, zero 1343
    405, 648, 933, 1308, 1325, 1823, 1437, 553, 782, 782, 920, 1325, 493, 903,
    493, 620, 1343, 983, 1235, 1290, 1326, 1280, 1336, 1172, 1329, 1336, 493, 493,
    1325, 1325, 1325, 1093, 1818, 1418, 1310, 1459, 1434, 1174, 1123, 1489, 1494, 542,
    1143, 1338, 1112, 1764, 1463, 1541, 1265, 1541, 1311, 1293, 1232, 1449, 1389, 1977,
    1404, 1362, 1292, 782, 620, 782, 1325, 1180, 1024, 1121, 1222, 1116, 1220, 1137,
    729, 1215, 1197, 493, 492, 1102, 496, 1768, 1180, 1173, 1215, 1214, 745, 1054,
    728, 1180, 1082, 1618, 1081, 1104, 1035, 782, 495, 782, 1325, 203, 102, 203,
  ], [
    { 120: ",." },
    { 5: "z", 10: "L", 15: ",.=\\", 20: "A", 40: "W", 50: "V", 105: "Y", 135: "T" },
    { 5: "ahmnsz", 10: "358Pc", 15: "&7DOQZ}", 20: "4", 30: "F", 40: "+-=e", 45: "W", 50: "X", 55: "K", 60: ">",
      70: "V", 75: "\\bop", 95: "A", 100: "L", 135: ",.TY" },
    { 10: "dl", 20: "5", 30: "4BE", 35: "12", 40: "6Gij", 45: "Z", 55: "38", 60: "t", 65: "C", 70: "JU",
      75: "RSf", 80: "09?", 85: "gq", 90: "/:;@", 95: "X", 100: "=", 105: "DOQ", 110: "r", 115: "Kk", 120: ">w",
      125: "&+-z", 130: "\\ux", 135: "Wvy", 140: "_", 145: "*^c", 155: "F", 160: "\"'", 180: ",.V", 190: "7",
      195: "T", 200: "APY", 205: "s", 210: "ahmn", 225: "bop", 230: "L", 235: "e" },
    { 5: "CDEOQ", 10: "/G", 15: "&=L\\t", 20: "\"'?JUZz", 22: "HIMN", 30: "<Rx", 35: "rw", 37: "vy", 40: "7A",
      45: ",.F", 50: "k", 60: "_", 70: "KP", 75: "f", 80: "X", 135: "W", 140: "V", 220: "Y", 245: "T" },
    { 5: "DOQvwxy", 10: "AR", 15: "=", 20: "JU_k", 25: "F", 30: "KP", 45: "7X", 100: "W", 115: "V", 200: "T",
      205: "Y" },
    { 10: "4W", 15: "&VY", 20: "X", 30: "K", 65: "L", 70: "A", 95: ",." },
    { 30: "_" },
  ]),
  face([ // italic, zero 1285
    492, 550, 821, 1231, 1238, 1702, 1371, 480, 660, 660, 820, 1238, 522, 830,
    522, 660, 1285, 913, 1192, 1220, 1233, 1192, 1232, 1081, 1243, 1231, 522, 522,
    1238, 1238, 1238, 964, 1794, 1291, 1300, 1402, 1413, 1134, 1084, 1454, 1436, 464,
    1026, 1259, 1078, 1706, 1434, 1518, 1224, 1518, 1270, 1227, 1211, 1430, 1293, 1896,
    1304, 1256, 1263, 660, 660, 660, 820, 1024, 1024, 1018, 1139, 1031, 1151, 1062,
    615, 1140, 1110, 424, 416, 961, 424, 1638, 1094, 1096, 1137, 1139, 698, 948,
    617, 1093, 974, 1450, 959, 976, 972, 660, 660, 660, 1238, 324, 28, 324,
  ], [
    { },
    { 20: "A", 30: "K", 40: ",.V", 60: "W", 110: "T", 120: "Y" },
    { 10: "BE", 20: "09DFOQSc", 30: "4", 40: "+-VZ", 50: "7abhmnops", 60: "&>We", 80: "X", 90: ",.\\",
      120: "ATY", 130: "KL", 160: "_" },
    { 20: "Eij", 30: "#:;", 40: "5}", 50: "1", 60: "t", 70: "=", 80: "/4dl", 90: "368CRSr", 100: "029JU",
      110: "B", 120: "@Zfkxz", 130: "GXvy", 140: "gq", 160: "+-Kuw", 170: "FT", 180: "DOQVc", 200: "\"'PWY",
      210: "&s", 220: ">\\", 225: "ahmn", 230: "A", 250: "*,.^e", 260: "Lbop", 280: "_", 320: "7" },
    { 10: "w", 15: "t", 20: "(,.FR[rvy{", 40: "fxz", 50: "Ak", 90: "LW", 100: "7KZ", 110: "V", 130: "X",
      180: "_", 200: "Y", 220: "T" },
    { 10: "Rrtvwy", 20: "AFs", 25: "k", 30: "x", 50: "W", 70: "K", 80: "7V", 90: "X_", 160: "TY" },
    { 20: "Xs", 25: "bop", 40: ",.KY", 60: "A", 70: "L" },
    { 20: "s" },
  ]),
];

const apply = Reflect.apply, includes = String.prototype.includes;

/** @param {string} current @param {string} char @param {number} group */
export function displayGroup(current, char, group) {
  if (current === char) return 7;
  if (char === 's') return 5;
  if (char === 't') return 6;
  return group === 2 && apply(includes, 'acdegoq', [char]) ? 4 : group;
}

export const DISPLAY_COUNT = faces.length;

/** @param {number} face @param {number} group @param {number} glyph */
export const displayAdvance = (face, group, glyph) => faces[face][group][glyph];

/** @param {number} face */
export const displayZero = face => faces[face][0][16];
