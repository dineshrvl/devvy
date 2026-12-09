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
