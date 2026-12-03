# rookery

A pixel sea lion that lives on your GitHub profile. It reacts to what you do on GitHub, eats the fish your visitors toss it, and hangs out with everyone else who installed it.

[![A sea lion catching a fish on a rock, with its colony next to it](assets/moods/fed.svg)](https://github.com/AlexisAmit/rookery)

It talks in Guaraní, English and Spanish, taking turns.

## What it does

| When | The sea lion |
|---|---|
| A visitor tossed a fish in the last 12 hours | catches it and says thanks |
| You published a release today | jumps through a hoop |
| A PR of yours got merged today | balances a ball on its nose |
| You got new stars today | claps |
| You got new followers today | barks hello |
| Most of this week's commits went into one repo | dives deep into it |
| You were active today | bobs its head, busy day |
| Quiet for a day or two | chills on the rock |
| Quiet for 3 to 13 days | sunbathes with shades on |
| Quiet for two weeks or more | sleeps under the moon |

The buoy keeps your contribution streak, and the bottom corner counts fish.

<details>
<summary>See every mood</summary>

| | |
|---|---|
| fed ![fed](assets/moods/fed.svg) | release ![release](assets/moods/release.svg) |
| merged ![merged](assets/moods/merged.svg) | stars ![stars](assets/moods/stars.svg) |
| follower ![follower](assets/moods/follower.svg) | diving ![diving](assets/moods/diving.svg) |
| active ![active](assets/moods/active.svg) | chill ![chill](assets/moods/chill.svg) |
| sunbathing ![sunbathing](assets/moods/sunbathing.svg) | sleeping ![sleeping](assets/moods/sleeping.svg) |

</details>

## Install (about 2 minutes)

1. If you don't have a profile README yet, create a public repo named exactly like your username, with a README.
2. Copy [examples/rookery.yml](examples/rookery.yml) into that repo as `.github/workflows/rookery.yml`.
3. Add this to your README.md, with your username in place of each `YOUR_USERNAME`:

   ```markdown
   [![rookery](https://raw.githubusercontent.com/YOUR_USERNAME/YOUR_USERNAME/HEAD/rookery/rookery.svg)](https://github.com/YOUR_USERNAME/YOUR_USERNAME/issues/new?title=rookery%3A%20toss%20a%20fish&body=Hit%20submit%20and%20the%20sea%20lion%20does%20the%20rest%20%F0%9F%90%9F)
   ```

4. Open the Actions tab, pick **rookery** and click **Run workflow**. Your sea lion shows up a minute later.

After that it updates every 6 hours on its own.

## Fish

The link around the image opens a new issue titled `rookery: toss a fish`. When someone submits it, the workflow feeds the sea lion, leaves a thank you in all three languages and closes the issue. One fish per person per day. Extra fish get a friendly "come back tomorrow".

Only issues whose title starts with `rookery` are touched, so normal issues on your repo are left alone.

Heads up: each fish is an issue on your repo, so GitHub sends you a notification for it. If that gets noisy, change the notification settings for that repo.

Don't want fish? Set `fish: false`.

## The colony

Once a day, this repo uses GitHub code search to find every workflow that uses `AlexisAmit/rookery` and writes the list to [colony.json](colony.json). Each sea lion reads that list and brings up to 6 neighbors onto its rock: people who follow each other with you first, then people you follow, then your followers, then everyone else. The picks reshuffle every day. Neighbors show up with their own fur and mood plus their username, nothing else.

To stay out, set `colony: false`. You won't be listed and your rock stays just yours.

## Settings

| Input | Default | What it does |
|---|---|---|
| `fur` | `brown` | `brown`, `golden`, `dark` or `silver` |
| `language` | `all` | `all` cycles Guaraní, English and Spanish. `gn`, `en` or `es` sticks to one |
| `fish` | `true` | Let visitors toss fish |
| `colony` | `true` | Join the colony and show neighbors |
| `colony-size` | `6` | How many neighbors, 0 to 6 |
| `output-dir` | `rookery` | Folder for `rookery.svg` and `state.json` |
| `username` | repo owner | Whose activity the sea lion follows |
| `dry-run` | `false` | Write the files into the workspace instead of committing |

Example:

```yaml
- uses: AlexisAmit/rookery@v1
  with:
    fur: golden
    language: es
```

## What it reads and writes

- It only reads public GitHub data: your contribution calendar, recent public events, merged PRs, releases, and your star and follower counts.
- It writes two files into your repo, `rookery/rookery.svg` and `rookery/state.json`, and only commits when something changed.
- The colony list holds your username, the repo that runs the workflow, and your sea lion's fur and mood.

## Working on it

```sh
npm install
npm run preview   # draws every mood into preview/, open preview/index.html
npm test          # unit tests plus full runs against a pretend GitHub
npm run build     # bundles dist/index.js, commit it along with your changes
```

The sea lion is drawn in `src/render/sealion.ts`, one letter per pixel. Everything it says lives in `src/i18n.ts`.

## Credits

Inspired by git-koi, Anthony Yalong's koi that swims on his GitHub profile.

Made by Alexis Acuña. MIT license.
