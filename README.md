# Soul Link Tracker

A desktop tracker for Pokémon Soul Link Nuzlocke runs.

## Install

### Windows

Download `Soul.Link.Tracker.Setup.<version>.exe` from the [latest release](https://github.com/nate-ackerman/soullink-tracker/releases/latest) and run it.

### Mac

Open Terminal and paste:

```bash
curl -fsSL https://raw.githubusercontent.com/nate-ackerman/soullink-tracker/main/scripts/install-mac.sh | bash
```

It downloads the right version for your Mac (Apple Silicon or Intel), puts it in Applications and opens it. Run the same line again to reinstall.

The Mac builds aren't signed by Apple, so a copy downloaded with a browser is marked as from the internet and macOS calls it "damaged". Installing with the line above avoids that, so there's no need for `xattr`.

## Updates

The tracker checks for a new version when it starts and every few hours, and downloads it in the background. When it's ready, a bar at the top says so: press **Restart to update**. **Settings → App updates** shows your version and has **Check for updates**.

On a Mac, the app needs to be in Applications to update itself. If it can't update itself, the bar offers the download instead.
