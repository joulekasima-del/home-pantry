# 🧺 Home Pantry

A simple grocery list + home stock app for the household.

- **At home** – every item you keep, how many you have, `−` when you use one, `+` when you add one.
- **Shopping** – items automatically appear when you have fewer than "keep at least". Grouped by shop, with an estimated total. Tap **✓ Bought**, enter how many → they're added to your home stock.
- **Ask Claude** – meal ideas from what's at home, what to buy, where to save money (needs your own Anthropic API key).
- **Share with the household** – syncs through a private GitHub Gist, so every phone sees the same list.
- **Works offline** – once opened, the app runs with no internet (e.g. in the shop). Changes are saved on the phone and sync to the household list when you are back online. Only Ask Claude needs internet.

## Deploy (GitHub Pages)
1. Push these files to a GitHub repo.
2. Repo → **Settings → Pages** → Source: *Deploy from a branch* → `main` / root.
3. Open `https://<your-username>.github.io/<repo-name>/` on your phone → Share → **Add to Home Screen**.

## Your data
Items are stored in your browser. Tokens and API keys are stored only on the device where you type them; nothing is in this repo.
