'use strict';

// Locale IDs with rule files in both games.
const LANGUAGES = {
  es_es: 'Español (España)',
  en: 'English',
  bg: 'Bulgarian',
  zh_cn: 'Chinese (Simplified)',
  zh_tw: 'Chinese (Traditional)',
  da: 'Danish',
  fi: 'Finnish',
  fr: 'French',
  de: 'German',
  id: 'Indonesian',
  it: 'Italian',
  jp: 'Japanese',
  ko: 'Korean',
  lv: 'Latvian',
  lt: 'Lithuanian',
  my: 'Malay',
  no: 'Norwegian',
  pl: 'Polish',
  pt_pt: 'Portuguese (Portugal)',
  ro: 'Romanian',
  ru: 'Russian',
  sr_la: 'Serbian (Latin)',
  sv_se: 'Swedish',
  th: 'Thai',
  tr: 'Turkish',
  vi: 'Vietnamese'
};
const DEFAULT_LANGUAGE = 'es_es';

const languageOptions = Object.entries(LANGUAGES).map(([id, label]) =>
  `<option value="${id}"${id === DEFAULT_LANGUAGE ? ' selected' : ''}>${label}</option>`
).join('\n');

function launchLanguage(value) {
  return typeof value === 'string' && Object.hasOwn(LANGUAGES, value) ? value : DEFAULT_LANGUAGE;
}

module.exports = {languageOptions, launchLanguage};
