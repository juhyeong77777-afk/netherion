'use strict';
// 이름 규칙: 2~10자, 영어 소문자·숫자·한글(완성형+자모)·ASCII 특수기호만. 대문자·공백·기타 문자 불가.
// public/online.js 에 같은 규칙이 복사되어 있다 (NAME_RE). 바꿀 때 둘 다 바꿀 것.
const NAME_RE = /^[a-z0-9가-힣ㄱ-ㅎㅏ-ㅣ!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]{2,10}$/u;

function normalizeName(name) {
  return typeof name === 'string' ? name.normalize('NFC') : '';
}

function nameError(raw) {
  const name = normalizeName(raw);
  const len = [...name].length;
  if (len < 2 || len > 10) return '이름은 2~10자여야 합니다';
  if (/[A-Z]/.test(name)) return '영어는 소문자만 쓸 수 있습니다';
  if (/\s/.test(name)) return '공백은 쓸 수 없습니다';
  if (!NAME_RE.test(name)) return '영어 소문자, 숫자, 한글, 특수기호만 쓸 수 있습니다';
  return null;
}

function passwordError(pw) {
  if (typeof pw !== 'string') return '비밀번호를 입력하세요';
  const len = [...pw].length;
  if (len < 4 || len > 64) return '비밀번호는 4~64자여야 합니다';
  return null;
}

module.exports = { NAME_RE, normalizeName, nameError, passwordError };
