---
lang: plaintext
docs: IANA media types | https://www.iana.org/assignments/media-types/media-types.xhtml
docs: MDN common MIME types | https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/MIME_types/Common_types
---
The media types you meet most, grouped. Type an extension, a file name or part of a type in the lookup above to search the full mime-db list (about 2,500 types, bundled with the app).

## Text and code

### Text
```
text/plain; charset=utf-8          .txt
text/html; charset=utf-8           .html .htm
text/css                           .css
text/csv                           .csv
text/markdown                      .md
text/calendar                      .ics
text/javascript                    .js .mjs   (the registered type; application/javascript is obsolete)
```

### Data
```
application/json                   .json
application/ld+json                .jsonld
application/x-ndjson               .ndjson  (JSON Lines; also application/jsonl)
application/xml                    .xml     (text/xml also works)
application/yaml                   .yaml .yml  (registered 2024)
application/toml                   .toml
application/problem+json           API error bodies (RFC 9457)
application/x-www-form-urlencoded  HTML form posts
multipart/form-data                forms with file uploads
application/graphql-response+json  GraphQL over HTTP responses
```

## Documents and archives

### Documents
```
application/pdf                                                              .pdf
application/vnd.openxmlformats-officedocument.wordprocessingml.document      .docx
application/vnd.openxmlformats-officedocument.spreadsheetml.sheet            .xlsx
application/vnd.openxmlformats-officedocument.presentationml.presentation    .pptx
application/msword                 .doc
application/vnd.ms-excel           .xls
application/vnd.oasis.opendocument.text   .odt
application/rtf                    .rtf
application/epub+zip               .epub
```

### Archives and binaries
```
application/zip                    .zip
application/gzip                   .gz
application/x-tar                  .tar
application/x-7z-compressed        .7z
application/vnd.rar                .rar
application/zstd                   .zst
application/octet-stream           unknown binary: the browser downloads it
application/wasm                   .wasm (needed for WebAssembly streaming)
application/vnd.android.package-archive   .apk
```

## Media

### Images
```
image/png                          .png
image/jpeg                         .jpg .jpeg
image/webp                         .webp
image/avif                         .avif
image/gif                          .gif
image/svg+xml                      .svg
image/x-icon                       .ico  (also image/vnd.microsoft.icon)
image/heic                         .heic
image/jxl                          .jxl
image/tiff                         .tif .tiff
```

### Audio and video
```
audio/mpeg                         .mp3
audio/mp4                          .m4a
audio/ogg                          .ogg .opus
audio/wav                          .wav
audio/flac                         .flac
audio/webm                         .weba
video/mp4                          .mp4
video/webm                         .webm
video/quicktime                    .mov
application/vnd.apple.mpegurl      .m3u8 (HLS playlist)
text/vtt                           .vtt (subtitles)
```

### Fonts
```
font/woff2                         .woff2
font/woff                          .woff
font/ttf                           .ttf
font/otf                           .otf
```

## Using them

### Headers
```
Content-Type: application/json; charset=utf-8
Accept: application/json, text/plain;q=0.8, */*;q=0.1
Content-Disposition: attachment; filename="data.csv"
X-Content-Type-Options: nosniff
```

### Detect a file's type
```shell
file --mime-type -b photo.jpg
xdg-mime query filetype report.pdf
python -c "import mimetypes; print(mimetypes.guess_type('a.webp'))"
```
