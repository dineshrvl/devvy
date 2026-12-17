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

## More types

### Security, certificates and keys
```
application/pkix-cert              .cer (DER certificate)
application/x-pem-file             .pem (common, not registered)
application/x-x509-ca-cert         .crt .der (CA certificate download)
application/pkcs8                  .p8 .key (private key)
application/x-pkcs12               .p12 .pfx
application/pkcs10                 .csr .p10
application/pkcs7-mime             .p7m .p7c
application/pgp-signature          .sig .asc
application/jwt                    a JSON Web Token
application/jose+json              JWS or JWE in JSON form
```

### Java, build and packages
```
application/java-archive           .jar .war .ear
application/x-java-jnlp-file       .jnlp
application/vnd.debian.binary-package  .deb
application/x-rpm                  .rpm
application/vnd.android.package-archive  .apk
application/x-apple-diskimage      .dmg
application/vnd.microsoft.portable-executable  .exe .dll
application/wasm                   .wasm (needed for WebAssembly streaming compile)
```

### Containers and Kubernetes
```
application/vnd.oci.image.manifest.v1+json         OCI image manifest
application/vnd.oci.image.index.v1+json            multi-platform index
application/vnd.docker.distribution.manifest.v2+json   Docker v2 manifest
application/vnd.cncf.helm.config.v1+json           Helm chart in an OCI registry
application/apply-patch+yaml                       kubectl server-side apply
application/merge-patch+json                       JSON merge patch (RFC 7386)
application/json-patch+json                        JSON Patch operations (RFC 6902)
application/strategic-merge-patch+json             Kubernetes strategic merge patch
```

### Data formats
```
application/vnd.apache.parquet     .parquet
application/vnd.apache.avro+binary Avro (also avro/binary in Kafka tools)
application/x-protobuf             protobuf bodies (also application/protobuf)
application/grpc                   gRPC over HTTP/2 (+proto, +json)
application/cbor                   .cbor
application/msgpack                MessagePack (also application/x-msgpack)
application/geo+json               .geojson
application/vnd.google-earth.kml+xml  .kml
text/tab-separated-values          .tsv
application/sql                    .sql
```

### Streaming and events
```
text/event-stream                  Server-Sent Events
application/vnd.apple.mpegurl      .m3u8 (HLS playlist)
application/dash+xml               .mpd (MPEG-DASH)
video/mp2t                         .ts (HLS segments)
application/octet-stream           unknown binary: browsers download it
```

## Headers in depth

### Content-Type parameters
```
Content-Type: text/plain; charset=utf-8
Content-Type: multipart/form-data; boundary=----7MA4YWxkTrZu0gW
Content-Type: application/json                  (JSON is UTF-8; no charset needed)
Content-Type: application/vnd.example.v2+json   (vendor type for API versioning)
```

### Content negotiation
```
Accept: application/json, text/plain;q=0.5, */*;q=0.1
Accept-Encoding: gzip, br, zstd
Content-Encoding: gzip                          (the body is compressed; the type is unchanged)
406 Not Acceptable                              no type the client accepts
415 Unsupported Media Type                      the server cannot read the body's type
```

### Downloads and safety
```
Content-Disposition: attachment; filename="report.csv"; filename*=UTF-8''r%C3%A9sum%C3%A9.csv
Content-Disposition: inline
X-Content-Type-Options: nosniff                 browsers trust Content-Type, do not guess
```
Serve user uploads with their checked type plus nosniff, and never as text/html from your own domain.

## Servers and code

### Set types in servers
```
# nginx: mime.types, plus
types { application/wasm wasm; application/yaml yaml yml; }
default_type application/octet-stream;
# Spring Boot (application.yml)
spring.mvc.contentnegotiation.media-types.yaml: application/yaml
# Java
Files.probeContentType(Path.of("report.pdf"))
MediaType.APPLICATION_JSON_VALUE
```

### Check what a server sends
```
curl -sI https://example.com/app.wasm | grep -i content-type
curl -s -o /dev/null -w '%{content_type}\n' https://example.com/
file --mime-type -b download.bin
```
