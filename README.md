# Welcome to React Router!

A modern, production-ready template for building full-stack React applications using React Router.

[![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz.svg)](https://stackblitz.com/github/remix-run/react-router-templates/tree/main/default)

## Features

- 🚀 Server-side rendering
- ⚡️ Hot Module Replacement (HMR)
- 📦 Asset bundling and optimization
- 🔄 Data loading and mutations
- 🔒 TypeScript by default
- 🎉 TailwindCSS for styling
- 📖 [React Router docs](https://reactrouter.com/)

## Getting Started

### Installation

Install the dependencies:

```bash
yarn install --frozen-lockfile
```

### Development

Set `VITE_POCKETBASE_URL` in a local `.env` file before starting the app. For example:

```dotenv
VITE_POCKETBASE_URL=http://127.0.0.1:8090
```

Shared reviews also require the server-only `POCKETBASE_SUPERUSER_EMAIL`,
`POCKETBASE_SUPERUSER_PASSWORD`, and `GUEST_SESSION_SECRET` variables. Generate a
session secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
Do not prefix these values with `VITE_`; the guest session secret must be at least
32 characters. Existing guest sessions expire with their invitation and become
invalid if the secret changes.

Shared review invitations are tied to a recipient email. Configure outgoing mail
in PocketBase under **Settings → Mail settings** before enabling invitations.
Avlokan sends a single-use verification code to the recipient. Codes expire after
10 minutes or when the invitation expires, whichever comes first.

For existing deployments, apply the shared review verification migration and
deploy its PocketBase hook before updating Avlokan. Previous invitation records
remain in PocketBase. Links without a recipient and sessions created before email
verification stop granting access. Create and send replacement links from **Share**
for reviewers who still need access. To revoke a link, set its `revoked` field in
the PocketBase `share_links` collection.

Deploy `1795512008_shared_review_access.js` alongside the matching app. It
requires a signed-in account for direct PocketBase review operations and
protects revision files, including existing uploads. The app streams files for
both workspace members and verified guests. Reload any workspace tabs opened
before rollout. Provision workspace accounts through PocketBase.

Guest feedback and media requests recheck the invitation each time. The open
review refreshes feedback every five seconds and on focus. Revocation blocks
new requests immediately and the next refresh closes the review. Guests can
reply, draw, update tasks, and mention or assign the inviter and existing task
assignees on that revision. Signed-in project membership is tracked in #34.

For deployment, use a PocketBase URL reachable by both the browser and the application server. Vite embeds this public URL during the build. Rebuild the app when the URL changes.

Start the development server with HMR:

```bash
yarn dev
```

Your application will be available at `http://localhost:5173`.

The landing page previews use optional public URLs. For local demos, put files
under `public/landing/` and set the corresponding paths in `.env.local` before
running or building the site.

```dotenv
VITE_LANDING_VIDEO_URL=/landing/preview.mp4
VITE_LANDING_IMAGE_URL=/landing/preview.jpg
VITE_LANDING_AUDIO_URL=/landing/preview.wav
VITE_LANDING_MODEL_URL=/landing/preview.glb
```

Chapters with no media URL show their format and description.

Install `pb_hooks/workspace_creation.pb.js` in the PocketBase instance’s hooks
directory and restart PocketBase to enable client, project, and asset creation
from the workspace. The hook uses the existing collections and access rules.

### PocketBase revision migration

Before deploying the revision upload changes, back up PocketBase and pause uploads. Copy
`pb_migrations/1795512000_revision_asset_versions.js` into the backend's existing
`pb_migrations/` directory and run `pocketbase migrate up` against its data directory.
The migration targets the existing Avlokan schema on PocketBase 0.29.1. It assigns R01,
R02 and subsequent versions in the order of each asset's legacy revision list. If a
revision has no parent or multiple links, resolve its ownership and rerun the migration.

Deploy the matching app before resuming uploads. The revision's `asset` relation is
the authoritative parent. To roll back this release, pause uploads and run
`pocketbase migrate down 1` while this migration is the most recent. Rollback rebuilds
the legacy asset lists in version order, including uploads since migration.

### PocketBase revision upload hook

After the revision migration, install `pb_hooks/revision_versions.pb.js` in the
PocketBase instance's `pb_hooks/` directory and restart PocketBase before
deploying the frontend. The hook assigns the next version inside the database
transaction that creates the revision. Older clients may still send a version
number during rollout. PocketBase assigns the stored value.

If an upload is interrupted, retry it in the same browser tab with the same
file, title and notes. The workspace checks whether that upload already reached
PocketBase before sending the file again.

To verify concurrent uploads and retry recovery, set `POCKETBASE_BIN` to the
PocketBase executable and run `node --test tests/revision-uploads.test.mjs`.
The test starts a disposable database on a local port.

### Typed revisions

Back up PocketBase and pause uploads before installing
`pb_migrations/1795512003_typed_revision_media.js` and
`pb_hooks/typed_revision_media.pb.js` in the backend's migration and hook
directories. Keep the existing revision version hook installed. Run
`pocketbase migrate up`, then restart PocketBase with the hooks before deploying
the app. The migration tags existing revisions as video and keeps their file
names and share URLs. The new hook validates the uploaded format and sandboxes
direct SVG file responses. SVG files can use internal styles and embedded
resources. Export SVG files with external assets embedded for the review preview.

The migration cannot be rolled back while still-image revisions exist.

For MP3 and WAV reviews, also install
`pb_migrations/1795512004_audio_revisions.js` and the updated typed media hook
before restarting PocketBase. Audio comments use the existing timestamp field
for both the start and end of a range.

For 3D model reviews, install `pb_migrations/1795512005_glb_viewpoints.js`
and the updated typed media hook. Upload self-contained GLB 2.0 files.
If export uses Draco or Basis/KTX2 compression, re-export with those options
disabled. Viewpoint comments keep the camera position, orientation and target.

Apply `pb_migrations/1795512009_revision_upload_limit.js` to raise the standard
50 MiB revision file limit to 256 MiB. The limit is shared by revision uploads,
with a separate 5 MiB maximum for SVG files. Adjust the `assets_revision.video`
file field in PocketBase to set a custom limit.

## Building for Production

Create a production build:

```bash
yarn build
```

## Deployment

### Docker Deployment

To build and run using Docker:

```bash
docker build --build-arg VITE_POCKETBASE_URL=https://pb.example.com -t my-app .

# Run the container
docker run -p 3000:3000 my-app
```

The containerized application can be deployed to any platform that supports Docker, including:

- AWS ECS
- Google Cloud Run
- Azure Container Apps
- Digital Ocean App Platform
- Fly.io
- Railway

### DIY Deployment

If you're familiar with deploying Node applications, the built-in app server is production-ready.

Make sure to deploy the output of `yarn build`

```
├── package.json
├── yarn.lock
├── build/
│   ├── client/    # Static assets
│   └── server/    # Server-side code
```

## Styling

This template comes with [Tailwind CSS](https://tailwindcss.com/) already configured for a simple default starting experience. You can use whatever CSS framework you prefer.

---

Built with ❤️ using React Router.
