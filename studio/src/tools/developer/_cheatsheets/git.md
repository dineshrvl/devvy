---
lang: shell
docs: Git reference | https://git-scm.com/docs
docs: Pro Git book | https://git-scm.com/book/en/v2
---
Everyday Git, grouped by task. Commands are for copying; replace the names in angle brackets. Commands that discard work are marked in the notes.

## Setup

### Identity and defaults
```
git config --global user.name "Ada Lovelace"
git config --global user.email ada@example.com
git config --global init.defaultBranch main
git config --global pull.rebase true          # rebase instead of merge on pull
git config --global push.autoSetupRemote true # first push creates the upstream
git config --list --show-origin               # every setting and where it comes from
```

### Useful aliases
```
git config --global alias.st status
git config --global alias.lg "log --oneline --graph --decorate --all"
git config --global alias.undo "reset --soft HEAD~1"
```

### Start a repository
```
git init
git clone https://github.com/org/repo.git
git clone --depth 1 https://github.com/org/repo.git     # latest commit only
git clone --filter=blob:none https://github.com/org/repo.git  # history without old file contents
```

## Daily work

### Status, stage and commit
```
git status -sb
git add file.txt            # one file
git add -A                  # everything, including deletions
git add -p                  # choose hunks interactively
git commit -m "feat: add login form"
git commit -am "fix: typo"  # stage tracked files and commit
```

### Look at changes
```
git diff                    # unstaged
git diff --staged           # what the next commit contains
git diff main...feature     # what feature adds since it branched
git diff --stat
git diff --name-only HEAD~3
git show <commit>           # one commit's changes
```

### Fix the last commit
Only for commits not yet pushed (or use push --force-with-lease after).
```
git commit --amend -m "better message"
git add forgotten.txt && git commit --amend --no-edit
git commit --amend --author="Ada <ada@example.com>" --no-edit
```

### Ignore files
```
echo "node_modules/" >> .gitignore
git rm -r --cached node_modules     # stop tracking files already committed
git check-ignore -v path/to/file    # which rule ignores it
```

## Branches

### Create, switch and list
```
git switch -c feature/login        # create and switch
git switch main
git switch -                       # previous branch
git branch -a                      # local and remote
git branch -vv                     # with upstream and ahead/behind
git branch -m new-name             # rename current branch
```

### Delete branches
```
git branch -d feature/login        # only if merged
git branch -D feature/login        # force (loses unmerged commits)
git push origin --delete feature/login
git fetch --prune                  # forget deleted remote branches
git branch --merged main | grep -v main | xargs git branch -d
```

### Merge
```
git switch main
git merge feature/login
git merge --no-ff feature/login    # always make a merge commit
git merge --squash feature/login && git commit
git merge --abort                  # give up a conflicted merge
```

### Rebase
Rewrites commits: do not rebase branches others have pulled.
```
git switch feature/login
git rebase main
git rebase -i HEAD~4               # squash, reword, reorder, drop
git rebase --continue              # after fixing conflicts
git rebase --abort
git rebase --onto main old-base feature   # move a branch to a new base
```

### Resolve conflicts
```
git status                         # files with conflicts
git checkout --ours path/file      # keep your side
git checkout --theirs path/file    # keep their side
git add path/file && git rebase --continue   # or git commit for a merge
git config --global rerere.enabled true      # remember resolutions
```

### Cherry-pick
```
git cherry-pick <commit>
git cherry-pick A^..B              # a range, A included
git cherry-pick -x <commit>        # note the original commit in the message
```

## Remotes

### Fetch, pull and push
```
git remote -v
git remote add origin git@github.com:org/repo.git
git fetch --all --prune
git pull --rebase
git push -u origin feature/login   # first push of a branch
git push --force-with-lease        # safe force: fails if someone else pushed
```

### Work with a fork
```
git remote add upstream https://github.com/original/repo.git
git fetch upstream
git rebase upstream/main
git push --force-with-lease
```

### Check out a pull request
```
git fetch origin pull/123/head:pr-123 && git switch pr-123   # GitHub
gh pr checkout 123                                           # GitHub CLI
```

## Undo

### Unstage or discard changes
git restore discards uncommitted edits for good.
```
git restore --staged file.txt      # unstage, keep the edit
git restore file.txt               # discard the edit
git restore --source=HEAD~2 file.txt   # file as it was 2 commits ago
git clean -nd                      # preview deleting untracked files
git clean -fd                      # delete untracked files and folders
```

### Undo commits
reset --hard throws away work; revert is safe on shared branches.
```
git reset --soft HEAD~1            # undo commit, keep changes staged
git reset HEAD~1                   # undo commit, keep changes unstaged
git reset --hard HEAD~1            # undo commit and its changes
git reset --hard origin/main       # match the remote exactly
git revert <commit>                # new commit that reverses one
git revert -m 1 <merge-commit>     # revert a merge
```

### Recover lost work
```
git reflog                         # every place HEAD has been
git switch -c rescue HEAD@{2}      # bring back a commit from the reflog
git fsck --lost-found              # dangling commits after a bad reset
```

## Stash

### Put work aside
```
git stash push -m "wip: login"     # tracked files
git stash -u                       # include untracked files
git stash list
git stash show -p stash@{0}
git stash pop                      # apply and remove
git stash apply stash@{1}          # apply and keep
git stash drop stash@{1}
git stash branch new-branch        # stash onto a new branch
```

## History

### Log
```
git log --oneline --graph --decorate --all
git log -p path/to/file            # a file's history with diffs
git log --author="Ada" --since="2 weeks ago"
git log -S "functionName"          # commits that added or removed text
git log -G "regex"                 # commits whose diff matches a regex
git log main..feature              # commits on feature not on main
git log --follow -- renamed.txt
```

### Who changed what
```
git blame -L 10,30 file.txt
git blame -w -C file.txt           # ignore whitespace, follow moved code
git shortlog -sn                   # commits per author
git show HEAD:path/file.txt        # a file at a commit
```

### Find the commit that broke something
```
git bisect start
git bisect bad                     # current commit is broken
git bisect good v1.4.0             # this one worked
git bisect run npm test            # let a command decide
git bisect reset
```

## Tags and releases

### Tags
```
git tag -a v1.2.0 -m "Release 1.2.0"
git push origin v1.2.0             # or --tags for all
git tag -d v1.2.0 && git push origin :refs/tags/v1.2.0
git describe --tags --abbrev=0     # latest tag
git log v1.1.0..v1.2.0 --oneline   # changes between releases
```

## Advanced

### Worktrees: two branches checked out at once
```
git worktree add ../hotfix hotfix/1.2.1
git worktree list
git worktree remove ../hotfix
```

### Submodules
```
git submodule add https://github.com/org/lib.git vendor/lib
git clone --recurse-submodules <url>
git submodule update --init --recursive
```

### Search and housekeeping
```
git grep -n "TODO" -- '*.ts'
git count-objects -vH              # repository size
git gc --prune=now
git maintenance start              # background maintenance
git lfs track "*.psd"              # Git LFS for big binary files
```

### Conventional commit messages
```
feat(auth): add password reset
fix(api): return 404 for missing orders
docs: update README
refactor!: drop Node 18 support

BREAKING CHANGE: requires Node 20 or later
```

## Rewrite history

### Interactive rebase: the todo list
In the editor, change pick to a command on each line; lines run top to bottom (oldest first). Rewrites commits: only on your own unpushed or unshared branch.
```
pick   a1b2c3d feat: add login form
reword d4e5f6a fix: typo in label         # edit the message only
edit   0badf00 feat: session cookie       # stop here to amend or split
squash 1234abc wip                        # merge into the one above, keep both messages
fixup  5678def fix review comments        # merge into the one above, drop this message
drop   9abcdef debug logging              # remove the commit
exec   npm test                           # run a command; stop if it fails
```

### Fixup commits that squash themselves
```
git commit --fixup=<commit>           # "fixup! <subject>" commit
git commit --fixup=reword:<commit>    # change only that commit's message
git rebase -i --autosquash main       # moves and squashes fixups for you
git config --global rebase.autoSquash true
git config --global rebase.autoStash true    # stash dirty work around a rebase
```

### Split one commit into two
Inside a rebase stopped at an edit line (or on HEAD).
```
git reset HEAD~1                      # undo the commit, keep its changes
git add -p && git commit -m "part 1"
git add -A && git commit -m "part 2"
git rebase --continue
```

### Stacked branches
--update-refs moves every branch pointing into the rebased range, so a stack of PR branches stays in line.
```
git rebase -i --update-refs main
git config --global rebase.updateRefs true
git range-diff main@{1}..feature@{1} main..feature   # compare a branch before and after a rebase
```

### Reuse conflict resolutions
rerere records how you fixed a conflict and replays it next time the same conflict appears.
```
git config --global rerere.enabled true
git rerere status
git rerere forget path/file           # drop a bad recorded resolution
```

### Remove a file or secret from all history
Rewrites every commit and changes all hashes: coordinate with the team, force-push, and rotate the leaked secret anyway. Needs git-filter-repo (pip install git-filter-repo).
```
git filter-repo --path secrets.env --invert-paths
git filter-repo --replace-text expressions.txt     # lines like: literal:AKIA...==>REMOVED
git push --force --all && git push --force --tags
```

## Undo recipes

### Committed on the wrong branch
```
git branch feature/x                  # keep the commits on a new branch
git reset --hard HEAD~2               # remove them here (discards nothing: they are on feature/x)
git switch feature/x
# or move one commit: on the right branch
git cherry-pick <commit>
```

### Undo a commit already pushed to a shared branch
Revert adds a new commit; never reset a shared branch.
```
git revert <commit>
git revert --no-commit A..B && git commit -m "revert: A..B"   # a range in one commit
git revert -m 1 <merge-commit>        # undo a merged PR
```

### Bring back a deleted branch or file
```
git reflog | grep "feature/x"         # find its last commit
git branch feature/x <hash>
git log --diff-filter=D --oneline -- path/file   # commit that deleted a file
git restore --source=<that-commit>~1 path/file
```

### Undo a bad merge, rebase or reset
ORIG_HEAD is where HEAD was before the last merge, rebase or reset. reset --hard discards uncommitted work.
```
git reset --hard ORIG_HEAD
git reset --hard HEAD@{1}             # one reflog step back
git merge --abort                     # still in the middle of a merge
```

### Throw away everything local
Destructive: uncommitted changes and untracked files are deleted.
```
git fetch origin
git reset --hard origin/main
git clean -fdx                        # -x also removes ignored files (build output, .env)
```

## Find and inspect

### More bisect
```
git bisect start HEAD v1.4.0          # bad, then good
git bisect skip                       # this commit cannot be tested
git bisect start --term-old=fast --term-new=slow   # hunting a change, not a bug
git bisect log > bisect.txt && git bisect replay bisect.txt
git bisect visualize --oneline
```

### Compare branches
```
git log --oneline --left-right --cherry-pick main...feature   # commits unique to each side
git merge-base main feature           # where they split
git branch --merged main              # safe to delete
git branch --no-merged main
git diff main...feature -- src/       # changes in one folder only
```

### Search the whole history
```
git log --all --oneline -- '**/Application.java'   # a file on any branch
git log -L :processOrder:src/OrderService.java      # history of one function
git rev-list --all | xargs git grep -n "password="  # text in any commit (slow)
git log --format='%h %an %ad %s' --date=short
```

## Large repositories

### Clone less
```
git clone --filter=blob:none <url>             # blobs fetched on demand (good default)
git clone --filter=tree:0 <url>                # even less; best for CI one-offs
git clone --depth 50 --single-branch -b main <url>
git fetch --unshallow                          # turn a shallow clone into a full one
```

### Sparse checkout: only some folders
```
git clone --filter=blob:none --sparse <url>
git sparse-checkout set services/shop-api libs/common
git sparse-checkout add services/deploy-kit
git sparse-checkout list
git sparse-checkout disable
```

### Speed up a big working tree
```
git config core.fsmonitor true                 # built-in file watcher (macOS, Windows)
git config core.untrackedCache true
git config feature.manyFiles true
git maintenance start                          # hourly prefetch, commit-graph, gc
scalar register                                # all of the above in one go
```

## Signing and hooks

### Sign commits with an SSH key
```
git config --global gpg.format ssh
git config --global user.signingkey ~/.ssh/id_ed25519.pub
git config --global commit.gpgsign true
git config --global tag.gpgsign true
echo "ada@example.com $(cat ~/.ssh/id_ed25519.pub)" >> ~/.ssh/allowed_signers
git config --global gpg.ssh.allowedSignersFile ~/.ssh/allowed_signers
git log --show-signature -1
```

### Separate work and personal identities
```
# ~/.gitconfig
[includeIf "gitdir:~/work/"]
    path = ~/.gitconfig-work
# ~/.gitconfig-work
[user]
    email = ada@example.com
    signingkey = ~/.ssh/id_work.pub
```

### Git hooks
Hooks live in .git/hooks and are not committed; point Git at a tracked folder to share them. A non-zero exit stops the commit or push; --no-verify skips them.
```
mkdir -p .githooks
cat > .githooks/pre-commit <<'SH'
#!/bin/sh
./mvnw -q spotless:check || { echo "run ./mvnw spotless:apply"; exit 1; }
SH
chmod +x .githooks/pre-commit
git config core.hooksPath .githooks
git commit --no-verify -m "skip hooks once"
```

### Other hooks worth knowing
```
commit-msg      # check the message format (Conventional Commits, Jira key)
pre-push        # run tests before pushing
prepare-commit-msg  # prefill the message, e.g. with the branch's ticket ID
post-checkout   # regenerate files after switching branch
```

## Patches and archives

### Share changes without a remote
```
git format-patch -3                    # last 3 commits as .patch files
git am *.patch                         # apply them as commits
git diff > change.diff && git apply --check change.diff && git apply change.diff
git bundle create repo.bundle --all    # whole repo in one file
git archive --format=tar.gz -o src.tar.gz HEAD   # a snapshot without .git
```
