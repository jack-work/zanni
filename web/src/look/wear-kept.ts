import { kept, lookFromQuery, wearLook } from "./pick";

const asked = lookFromQuery(location.search, document.documentElement.dataset.theme);
wearLook({ ...kept(), ...asked });
