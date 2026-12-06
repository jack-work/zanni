# Sign-in page

`pages/signin` serves as plain files, with gesso and fontpack copied under `z/`.
Run `bin/zanni-signin` after changing those assets. It copies their stylesheets,
the three fonts the page uses and their licenses. `checks.signin`, included in
`checks.release`, regenerates that directory and compares it with the committed
copy so the page cannot keep an old ground or fontpack unnoticed.
