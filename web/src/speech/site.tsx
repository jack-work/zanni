import "./site.css";
import { speechPage } from "./main";

const host = document.getElementById("app");
if (!host) throw new Error("the speech page needs #app");
host.replaceChildren();
speechPage(host);
