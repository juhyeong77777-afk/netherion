// 배포 설정
// server: 온라인 서버 주소. 이 PC에서 직접 서버를 켠 경우(localhost)에는 그 서버를 쓴다.
// googleClientId: 구글 OAuth 웹 클라이언트 ID (공개값, 비밀 아님)
(function () {
  var RENDER = 'https://netherion.onrender.com';
  var app = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && location.port === '8080';
  window.NETHERION_CONFIG = {
    server: app || !local ? RENDER : '',
    googleClientId: '45896715440-biqus4hke9pereq47m2n2ro0385v1jql.apps.googleusercontent.com',
  };
})();
