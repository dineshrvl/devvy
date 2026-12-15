# Your first test in 30 seconds

**Quick test** asks for a URL and opens a short, readable k6 script:

```js
export const options = {
  vus: 5,              // users at the same time
  duration: '30s',     // how long
  thresholds: { http_req_duration: ['p(95)<800'] },  // pass/fail
};
export default function () {
  const res = http.request("GET", "https://your-app.test/");
  check(res, { 'status is 2xx': (r) => r.status >= 200 && r.status < 300 });
  sleep(1);
}
```

It runs straight away. Change a number, press **▶ Run** above the file, and compare.

**From your browser:** in DevTools › Network, right-click a request › **Copy as cURL**, then **Paste a curl…**. Passwords and API keys in the headers go to VS Code's secret storage, never into the file.

Test only systems you own or may test.
