'use strict';

const PERSON = 'miller';
const LIST = '@' + 'c0dea000'.repeat(4);
const LEAD = '@' + 'c0dea001'.repeat(4);
const FIGARO = 'c0ffee02'.repeat(4);
const HOLDER = 'c0ffee01'.repeat(4);
const LANDS_MS = 300;

const QUESTIONS = [
  ['Sell the old stone or keep it?', 'The buyer is waiting. He pays forty for it, and we have no use for it before the spring.', { name: 'Mill Lead', role: LEAD }, 90, { options: ['sell', 'keep'], about: FIGARO }],
  ['Which colour shall the door have?', 'The painter comes on Friday.', { name: 'Paint the mill', figaro: FIGARO }, 20, {}],
  ['May the mill stand still on Sunday, so that the wheel and both paddles can be taken out and mended in one go?', 'It takes a day.', { name: 'Mill Lead', role: LEAD }, 60 * 26, { options: ['yes', 'no', 'only the afternoon'] }],
  ['Who carries the flour to town?', 'Nobody has said so yet.', { name: 'Mill Lead', role: LEAD }, 60 * 50, {}],
  ['Shall we take the second lamp too?', 'It costs nine.', { name: 'Paint the mill', figaro: FIGARO }, 60 * 80, { options: ['yes', 'no'] }],
];

const idOf = (n) => (0xa1 + n).toString(16).padStart(12, '0');
const formOf = (n) => '@' + (0xa1 + n).toString(16).padStart(32, '0');

function standIn(count = 2, now = Date.now()) {
  const forms = {};
  const listed = {};
  const ago = (min) => new Date(now - min * 60000).toISOString().slice(0, 19) + 'Z';
  const put = (n) => {
    const [title, text, asker, min, more] = QUESTIONS[n % QUESTIONS.length];
    const at = ago(min);
    const { about, ...own } = more;
    forms[formOf(n)] = { name: 'august issue ' + idOf(n), august: { spec: 1, id: idOf(n), type: 'QUESTION', state: 'NEW', title, text, priority: 'NEXT', answerer: PERSON, owner: { form: LEAD, name: 'Mill Lead' }, asker: { person: PERSON }, created_at: at, blocks: false, ...own } };
    listed[idOf(n)] = { issue: formOf(n) + '#' + idOf(n), title, asker, at, priority: 'NEXT', ...more };
  };
  for (let n = 0; n < count; n++) put(n);
  const list = () => ({ name: 'august waits ' + PERSON, august_waits: { spec: 1, person: PERSON, questions: { ...listed } } });
  const roles = [
    { id: LIST, name: 'august waits ' + PERSON, form: list() },
    { id: LEAD, name: 'Mill Lead', target: HOLDER, form: { 'role-name': 'Mill Lead', 'target-aria': HOLDER } },
  ];
  const leave = (core, id) => {
    delete listed[id];
    core.setRole(LIST, list());
  };
  return {
    person: PERSON, roles, forms, list: LIST, idOf, formOf,
    ask: (core, n) => {
      put(n);
      core.setForm(formOf(n), forms[formOf(n)]);
      core.setRole(LIST, list());
    },
    close: (core, id, late = LANDS_MS, value = 'elsewhere') => {
      const form = Object.keys(forms).find((f) => forms[f].august.id === id);
      forms[form].august = { ...forms[form].august, state: 'CLOSED', close: { by: { person: PERSON }, at: ago(0), result: 'DONE', proof: { kind: 'ANSWER', value } } };
      core.setForm(form, forms[form]);
      setTimeout(() => leave(core, id), late);
    },
    answer(core, { issue, title, option, text }) {
      const [form, id] = String(issue).split('#');
      const own = forms[form] && forms[form].august;
      if (!own || own.id !== id) return [404, 'There is no such question.'];
      if (own.state === 'CLOSED') return [409, 'This question is answered already.'];
      if (own.title !== title || (option !== undefined && !(own.options || []).includes(option))) return [409, 'The question has changed; read it again.'];
      if (!option && !text) return [400, 'An answer needs a choice or words.'];
      this.close(core, id, LANDS_MS, text || option);
      return [200, 'Written, ' + listed[id].asker.name + ' knows.'];
    },
  };
}

module.exports = { standIn };
