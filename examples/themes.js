(function () {
  var themes = ["band", "figaro", "registro", "tree"];
  var schemes = ["light", "dark"];
  var grid = document.getElementById("grid");
  var specimen = document.getElementById("specimen");
  themes.forEach(function (theme) {
    schemes.forEach(function (scheme) {
      var cell = document.createElement("article");
      cell.className = "tg-cell";
      cell.dataset.theme = theme;
      cell.dataset.scheme = scheme;
      cell.append(specimen.content.cloneNode(true));
      cell.querySelector(".tg-name").textContent = theme + " · " + scheme;
      grid.append(cell);
    });
  });
})();
