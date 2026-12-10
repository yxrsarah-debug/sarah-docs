// Demo content so reviewers can test sharing immediately (free hosting resets the disk on redeploy).
import type { Repo } from "./db.ts";

export function seedDemo(repo: Repo) {
  const [alice, bob, carol] = repo.users();
  if (!alice || repo.listOwned(alice.id).length > 0) return;

  const plan = repo.createDoc(
    alice.id,
    "Q1 Launch Plan",
    `<h1>Q1 Launch Plan</h1><p>Owner: <strong>Alice</strong>. This doc is shared with <em>Bob (editor)</em> and <u>Carol (viewer)</u>.</p>
     <h2>Goals</h2><ol><li>Ship the beta to 20 design partners</li><li>Collect feedback weekly</li></ol>
     <h2>Open questions</h2><ul><li>Pricing for teams?</li><li>Do we need SSO for launch?</li></ul>`,
  );
  repo.upsertShare(plan, bob.id, "editor");
  repo.upsertShare(plan, carol.id, "viewer");

  repo.createDoc(alice.id, "Alice's private notes", "<p>Only Alice can see this document.</p>");

  // A deliberately rough draft for trying ✨ Review (AI suggestion mode).
  const draft = repo.createDoc(
    alice.id,
    "Draft: Welcome email for new customers",
    `<h2>Welcome to Ajaia!</h2>
     <p>Hi there, we are super excited that you have decided to joined us and we wanted to reach out in order to say thank you so much.</p>
     <p>In the next few days you will recieve an email from your account manager who will help you get setup with the product and answer any questions that you might possibly have.</p>
     <h3>Things to do first</h3>
     <ul><li>Invite you're team members so everyone can collaborate together.</li><li>Upload you first document, it only takes a minute.</li></ul>
     <p>If you have any issues at all please dont hesitate to contact our support team who are available basically all the time.</p>`,
  );
  repo.upsertShare(draft, bob.id, "editor");

  const notes = repo.createDoc(bob.id, "Design review notes", "<h2>Design review</h2><p>Shared with Alice as a viewer.</p>");
  repo.upsertShare(notes, alice.id, "viewer");
}
