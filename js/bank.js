/*
 * Question bank loader.
 *
 * Each data file calls LT_addLetter(letter, rows). A row is
 *   [difficulty, category, question, answer, funFact]
 * where difficulty is "W" (warm-up), "M" (medium) or "T" (tricky).
 * Rows are expanded into the full record format:
 *   { id, letter, question, answer, funFact, category, difficulty }
 */
(function (root) {
  var DIFFICULTY = { W: "warm-up", M: "medium", T: "tricky" };
  var bank = root.LT_BANK || {};

  function addLetter(letter, rows) {
    var list = bank[letter] || (bank[letter] = []);
    rows.forEach(function (row) {
      var n = list.length + 1;
      list.push({
        id: letter + "-" + (n < 10 ? "0" + n : String(n)),
        letter: letter,
        question: row[2],
        answer: row[3],
        funFact: row[4],
        category: row[1],
        difficulty: DIFFICULTY[row[0]] || row[0]
      });
    });
  }

  /*
   * Picture rounds: the room sees a picture (emoji, or a combination of emoji
   * that together make a word or name) and guesses what it shows.
   * Row format: [difficulty, picture, prompt, answer, funFact]
   */
  var pictures = root.LT_PICTURES || {};

  function addPictures(letter, rows) {
    var list = pictures[letter] || (pictures[letter] = []);
    rows.forEach(function (row) {
      var n = list.length + 1;
      list.push({
        id: "PIC-" + letter + "-" + (n < 10 ? "0" + n : String(n)),
        letter: letter,
        picture: row[1],
        question: row[2],
        answer: row[3],
        funFact: row[4],
        category: "Picture",
        difficulty: DIFFICULTY[row[0]] || row[0]
      });
    });
  }

  /*
   * Photo rounds: a real photograph (a landmark, painting, person, animal,
   * city or flag) and the room names what it shows. The images are saved in
   * the repo under images/ so the game works offline.
   * Row format: [difficulty, image file, prompt, answer, funFact, credit]
   * The credit (photographer, licence, source) is shown after the reveal.
   */
  function addPhotos(letter, rows) {
    var list = pictures[letter] || (pictures[letter] = []);
    rows.forEach(function (row) {
      var n = list.length + 1;
      list.push({
        id: "PIC-" + letter + "-" + (n < 10 ? "0" + n : String(n)),
        letter: letter,
        image: row[1],
        question: row[2],
        answer: row[3],
        funFact: row[4],
        credit: row[5],
        category: "Picture",
        difficulty: DIFFICULTY[row[0]] || row[0]
      });
    });
  }

  root.LT_BANK = bank;
  root.LT_addPhotos = addPhotos;
  root.LT_addLetter = addLetter;
  root.LT_PICTURES = pictures;
  root.LT_addPictures = addPictures;
})(typeof window !== "undefined" ? window : globalThis);
