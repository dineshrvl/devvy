/** .gitignore rule sets written for Devvy. Key, display name, extra names people type, rules. */
export const GITIGNORE: { key: string; name: string; also: string[]; rules: string }[] = [
  { key: 'node', name: 'Node.js', also: ['javascript', 'js', 'npm', 'typescript', 'ts', 'yarn', 'pnpm'], rules: `node_modules/
npm-debug.log*
yarn-debug.log*
yarn-error.log*
pnpm-debug.log*
.pnpm-store/
.yarn/cache
.yarn/install-state.gz
.npm
.eslintcache
*.tsbuildinfo
dist/
build/
coverage/
.nyc_output/
.env
.env.*
!.env.example` },
  { key: 'react', name: 'React / Vite', also: ['vite', 'vue', 'svelte', 'frontend'], rules: `node_modules/
dist/
dist-ssr/
build/
.vite/
*.local
.env
.env.*
!.env.example
coverage/
storybook-static/` },
  { key: 'nextjs', name: 'Next.js', also: ['next'], rules: `node_modules/
.next/
out/
build/
.vercel
next-env.d.ts
*.tsbuildinfo
.env*.local
coverage/` },
  { key: 'python', name: 'Python', also: ['py', 'pip', 'poetry'], rules: `__pycache__/
*.py[cod]
*.so
.Python
build/
dist/
*.egg-info/
.eggs/
.venv/
venv/
env/
.pytest_cache/
.mypy_cache/
.ruff_cache/
.tox/
.coverage
.coverage.*
htmlcov/
.ipynb_checkpoints/
.env` },
  { key: 'django', name: 'Django', also: [], rules: `*.log
local_settings.py
db.sqlite3
db.sqlite3-journal
media/
staticfiles/
__pycache__/
*.py[cod]
.env` },
  { key: 'java', name: 'Java', also: ['maven', 'gradle', 'spring'], rules: `*.class
*.jar
*.war
*.ear
*.log
hs_err_pid*
target/
build/
.gradle/
!gradle/wrapper/gradle-wrapper.jar
out/` },
  { key: 'kotlin', name: 'Kotlin / Android', also: ['android'], rules: `*.iml
.gradle/
local.properties
build/
captures/
.externalNativeBuild/
.cxx/
*.apk
*.aab
*.keystore
!debug.keystore
.kotlin/` },
  { key: 'go', name: 'Go', also: ['golang'], rules: `*.exe
*.exe~
*.dll
*.so
*.dylib
*.test
*.out
bin/
vendor/
go.work
go.work.sum
coverage.txt` },
  { key: 'rust', name: 'Rust', also: ['cargo'], rules: `target/
debug/
**/*.rs.bk
*.pdb
# Keep Cargo.lock for applications, remove the next line for those
Cargo.lock` },
  { key: 'c', name: 'C / C++', also: ['cpp', 'c++', 'cmake'], rules: `*.o
*.obj
*.a
*.lib
*.so
*.so.*
*.dylib
*.dll
*.exe
*.out
*.gch
*.pch
build/
cmake-build-*/
CMakeCache.txt
CMakeFiles/
compile_commands.json` },
  { key: 'dotnet', name: 'C# / .NET', also: ['csharp', 'c#', 'net', 'visualstudio'], rules: `bin/
obj/
*.user
*.suo
*.userosscache
*.sln.docstates
.vs/
[Dd]ebug/
[Rr]elease/
*.nupkg
packages/
TestResults/
project.lock.json` },
  { key: 'ruby', name: 'Ruby', also: ['gem', 'bundler'], rules: `*.gem
*.rbc
.bundle/
vendor/bundle
coverage/
pkg/
tmp/
.byebug_history
.rspec_status` },
  { key: 'rails', name: 'Rails', also: [], rules: `log/*
!log/.keep
tmp/*
!tmp/.keep
storage/*
!storage/.keep
public/assets
public/packs
config/master.key
config/credentials/*.key
.byebug_history
.env` },
  { key: 'php', name: 'PHP / Composer', also: ['composer'], rules: `vendor/
composer.phar
.phpunit.result.cache
.php-cs-fixer.cache
*.log
.env` },
  { key: 'laravel', name: 'Laravel', also: [], rules: `vendor/
node_modules/
public/hot
public/storage
public/build
storage/*.key
bootstrap/cache/*
.env
.env.backup
.phpunit.result.cache
npm-debug.log` },
  { key: 'swift', name: 'Swift / Xcode', also: ['xcode', 'ios', 'objective-c'], rules: `xcuserdata/
*.xcuserstate
DerivedData/
build/
*.ipa
*.dSYM.zip
*.dSYM
.build/
Packages/
Pods/
Carthage/Build/
fastlane/report.xml
fastlane/screenshots` },
  { key: 'flutter', name: 'Flutter / Dart', also: ['dart'], rules: `.dart_tool/
.packages
.pub-cache/
.pub/
build/
.flutter-plugins
.flutter-plugins-dependencies
*.iml
coverage/` },
  { key: 'terraform', name: 'Terraform', also: ['tf', 'opentofu'], rules: `.terraform/
*.tfstate
*.tfstate.*
crash.log
crash.*.log
*.tfvars
*.tfvars.json
override.tf
override.tf.json
*_override.tf
.terraformrc
terraform.rc` },
  { key: 'docker', name: 'Docker', also: ['compose'], rules: `docker-compose.override.yml
.docker/
*.pid` },
  { key: 'unity', name: 'Unity', also: [], rules: `[Ll]ibrary/
[Tt]emp/
[Oo]bj/
[Bb]uild/
[Bb]uilds/
[Ll]ogs/
[Uu]ser[Ss]ettings/
*.csproj
*.unityproj
*.sln
*.pidb.meta
*.pdb.meta
sysinfo.txt
*.apk
*.unitypackage` },
  { key: 'macos', name: 'macOS', also: ['mac', 'osx'], rules: `.DS_Store
.AppleDouble
.LSOverride
._*
.Spotlight-V100
.Trashes
.fseventsd` },
  { key: 'windows', name: 'Windows', also: ['win'], rules: `Thumbs.db
Thumbs.db:encryptable
ehthumbs.db
Desktop.ini
$RECYCLE.BIN/
*.lnk` },
  { key: 'linux', name: 'Linux', also: [], rules: `*~
.fuse_hidden*
.directory
.Trash-*
.nfs*` },
  { key: 'vscode', name: 'VS Code', also: ['code', 'visual studio code'], rules: `.vscode/*
!.vscode/settings.json
!.vscode/tasks.json
!.vscode/launch.json
!.vscode/extensions.json
*.code-workspace
.history/` },
  { key: 'jetbrains', name: 'JetBrains IDEs', also: ['idea', 'intellij', 'pycharm', 'webstorm'], rules: `.idea/
*.iws
*.iml
*.ipr
out/
cmake-build-*/` },
  { key: 'vim', name: 'Vim', also: ['neovim'], rules: `[._]*.s[a-v][a-z]
[._]*.sw[a-p]
[._]s[a-rt-v][a-z]
[._]sw[a-p]
Session.vim
.netrwhist
tags` },
  { key: 'secrets', name: 'Secrets and keys', also: ['env', 'keys'], rules: `.env
.env.*
!.env.example
*.pem
*.key
*.p12
*.pfx
id_rsa
id_ed25519
credentials.json
secrets.yml` },
];
