# Platforms

Use Claude in Chrome with the user's own logged-in sessions, one new tab per platform. Read pages as
text where you can, and act at a human pace. If you're logged out, stop and ask the user to log in.

## LinkedIn

**Find.** Search posts from the last week, newest first:
`https://www.linkedin.com/search/results/content/?keywords=<terms>&datePosted=%22past-week%22&sortBy=%22date_posted%22`.
Try 2–3 phrasings of the signal (the words people would actually post). For each promising author:
- open their profile and check the headline and current role against the audience,
- open `<profile>/recent-activity/all/` for their latest posts and comments; pick the most specific
  one from the last 14 days,
- use the post's own URL for `activity_url` (the "Copy link to post" menu item) and the profile URL
  without query parameters for `profile`.

**Send.**
- Not connected: on the profile, **Connect** (it may be under **More**) → **Add a note** → paste
  the message → **Send**. If LinkedIn asks for the person's email, skip the lead.
- Already a 1st-degree connection: **Message**, paste and send.
- A note over the limit (300, or 200 on a free account) means the draft skipped a test: stop and
  check again.
- Stop on "You've reached the weekly invitation limit", a CAPTCHA, or any restriction notice.

## Reddit

**Find.** `https://www.reddit.com/search/?q=<terms>&type=posts&t=week` (also `type=comments`). Prefer
subreddits for the audience. Check the author's profile (`/user/<name>/`) for recent activity and
whether they describe themselves as fitting the audience. Skip accounts younger than a month, bots,
moderators acting as moderators, and anyone whose bio says no DMs.

**Send.** Reddit drafts need `subject:` in the header. Open
`https://www.reddit.com/message/compose/?to=<name>`, fill the subject and message, then send. If only
chat is offered, use chat with the message alone. Never post a public reply instead, and never cross
a subreddit's rule against soliciting.

## X

**Find.** `https://x.com/search?q=<terms>&f=live`. Check the bio and recent posts.

**Send.** Only by DM, and only if the profile shows the message button. If DMs are closed, skip the
lead: don't reply publicly.

## Any other network

If the user names another network: find people by searching recent posts for the signal, confirm
the audience from their profile, and send only through that network's private message or connection
request. Use the lowercase network name as `platform` (it gets the `default` daily cap). If there is
no private channel, draft only and tell the user.
