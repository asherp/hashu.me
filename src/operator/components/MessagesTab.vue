<template>
  <div>
    <div v-if="!inbox" class="op-card q-pa-md op-muted">
      Messages aren't available on this mine.
    </div>
    <template v-else>
      <div v-if="!inbox.on" class="op-card q-pa-md op-muted q-mb-md">
        Direct messages are off: set HASHU_NOSTR_RELAYS on the mine so people
        can message it at its npub.
      </div>
      <div class="text-caption op-muted q-mb-sm ellipsis">
        Messages to <span class="op-mono">{{ inbox.npub }}</span>
      </div>

      <q-input
        v-if="!peer"
        v-model="to"
        class="q-mb-sm"
        outlined
        dense
        placeholder="npub1…"
        aria-label="Message an npub"
        data-testid="new-peer"
        :error="!!toError"
        :error-message="toError"
        hide-bottom-space
        @update:model-value="toError = ''"
        @keydown.enter.prevent="startNew"
      >
        <template #append>
          <q-btn
            flat
            dense
            round
            icon="add_comment"
            aria-label="New message"
            data-testid="new-message"
            @click="startNew"
          />
        </template>
      </q-input>

      <q-list v-if="!peer" class="op-card" separator>
        <q-item v-if="!conversations.length" class="op-muted"
          >No messages yet.</q-item
        >
        <q-item
          v-for="c in conversations"
          :key="c.peer"
          clickable
          data-testid="conversation"
          @click="openPeer(c.peer)"
        >
          <q-item-section>
            <q-item-label
              v-if="nameFor(c.peer)"
              class="ellipsis text-weight-medium"
              data-testid="peer-name"
              >{{ nameFor(c.peer) }}</q-item-label
            >
            <q-item-label v-else class="op-mono ellipsis">{{
              short(c.npub)
            }}</q-item-label>
            <q-item-label caption class="ellipsis">{{
              preview(lastOf(c))
            }}</q-item-label>
          </q-item-section>
          <q-item-section side>
            <q-item-label caption>{{ fmtAgo(c.last_at * 1000) }}</q-item-label>
            <q-badge
              v-if="c.unread"
              rounded
              color="orange-8"
              :label="c.unread"
            />
          </q-item-section>
        </q-item>
      </q-list>

      <div v-else class="op-card q-pa-md">
        <div class="row items-center q-mb-sm">
          <q-btn
            flat
            dense
            round
            icon="arrow_back"
            aria-label="All messages"
            @click="peer = ''"
          />
          <div class="col q-ml-sm" style="min-width: 0">
            <div
              v-if="nameFor(peer)"
              class="ellipsis text-weight-medium"
              data-testid="thread-name"
            >
              {{ nameFor(peer) }}
            </div>
            <div
              class="op-mono ellipsis"
              :class="{ 'text-caption op-muted': nameFor(peer) }"
            >
              {{ current?.npub || peer }}
            </div>
          </div>
        </div>
        <div
          ref="thread"
          class="column no-wrap q-gutter-y-sm op-thread"
          data-testid="thread"
        >
          <div
            v-for="msg in thread"
            :key="msg.id"
            class="op-bubble"
            :class="msg.outgoing ? 'op-bubble-out' : 'op-bubble-in'"
          >
            <div
              v-if="hashesOf(msg.text)"
              class="row items-center no-wrap q-gutter-x-xs"
            >
              <HashuLogoIcon :size="16" />
              <span class="text-weight-medium">Hashes</span>
              <span class="op-muted">{{ hashesOf(msg.text) }}</span>
            </div>
            <div v-else style="white-space: pre-wrap">{{ msg.text }}</div>
            <div class="text-caption op-muted q-mt-xs">
              {{ fmtTime(msg.created_at * 1000) }}
            </div>
          </div>
        </div>
        <div class="row q-gutter-sm items-end q-mt-md no-wrap">
          <q-input
            v-model="text"
            class="col"
            outlined
            dense
            autogrow
            :placeholder="thread.length ? 'Reply' : 'Message'"
            data-testid="reply-input"
            @keydown.enter.exact.prevent="reply"
          />
          <q-btn
            unelevated
            round
            color="primary"
            icon="send"
            aria-label="Send"
            :disable="!text.trim()"
            :loading="busy === 'reply'"
            @click="reply"
          />
        </div>
        <div class="row q-mt-sm">
          <q-btn flat no-caps dense @click="hashesOpen = true">
            <HashuLogoIcon :size="16" class="q-mr-xs" /> Send hashes
          </q-btn>
        </div>
      </div>
    </template>

    <q-dialog v-model="hashesOpen">
      <q-card style="min-width: 300px; max-width: 420px">
        <q-card-section class="text-h6 row items-center q-gutter-x-sm">
          <HashuLogoIcon :size="22" /><span>Send hashes</span>
        </q-card-section>
        <q-card-section class="column q-gutter-y-md q-pt-none">
          <div class="text-body2 op-muted">
            The mine issues new hashes and sends them in a direct message. They
            count as owed, like any sale.
          </div>
          <q-input
            v-model.number="amount"
            outlined
            dense
            type="number"
            min="1"
            step="1"
            label="Amount (TiH)"
            :hint="amount ? fmtHashes(amount) : ''"
          />
          <q-select
            v-model="epoch"
            :options="epochOptions"
            emit-value
            map-options
            outlined
            dense
            label="Epoch"
            data-testid="epoch-select"
          >
            <template v-if="epochWhy" #after-options>
              <q-item dense data-testid="epoch-why">
                <q-item-section class="text-caption op-muted">
                  {{ epochWhy }}
                </q-item-section>
              </q-item>
            </template>
          </q-select>
          <div
            v-if="epoch != null"
            class="text-caption op-muted"
            data-testid="epoch-note"
          >
            Dated to epoch {{ epoch }}: owed in that epoch, not now. Wallets can
            spend them once it starts; Hashu.me can pass them on before.
          </div>
          <q-input v-model="note" outlined dense label="Note (optional)" />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat no-caps label="Cancel" v-close-popup />
          <q-btn
            unelevated
            no-caps
            color="primary"
            label="Send"
            :disable="!(amount > 0)"
            :loading="busy === 'hashes'"
            @click="sendHashes"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from "vue";
import HashuLogoIcon from "components/icons/HashuLogoIcon.vue";
import { call, type OperatorMint } from "../api";
import type { MintSnapshot } from "../store";
import { fmtAgo, fmtDuration, fmtHashes, fmtTime } from "../format";
import { loadProfiles, profileName } from "../profiles";

/** An epoch hashes can be sent in, from the mine's plan. */
type SendEpoch = {
  epoch: number;
  current: boolean;
  starts_at?: number;
  free_tih?: number | null;
  in_window: boolean;
};

export default defineComponent({
  name: "MessagesTab",
  components: { HashuLogoIcon },
  props: {
    mint: { type: Object as PropType<OperatorMint>, required: true },
    snap: { type: Object as PropType<MintSnapshot>, required: true },
  },
  emits: ["changed"],
  data() {
    return {
      peer: "",
      /** Bumped when profile names arrive, so names re-render. */
      profilesTick: 0,
      /** An npub or hex key typed to start a new conversation. */
      to: "",
      toError: "",
      text: "",
      busy: "",
      hashesOpen: false,
      amount: 1024 as number | null,
      note: "",
      /** Epoch to date the hashes to; null is the current one. */
      epoch: null as number | null,
      epochs: [] as SendEpoch[],
      /** The mine's sales horizon in hours, from its plan. */
      horizonHours: null as number | null,
    };
  },
  computed: {
    inbox(): any {
      return this.snap.inbox;
    },
    conversations(): any[] {
      return [...(this.inbox?.conversations || [])].sort(
        (a, b) => b.last_at - a.last_at
      );
    },
    profilePeers(): string[] {
      const peers = this.conversations.map((c) => c.peer);
      if (this.peer && !peers.includes(this.peer)) peers.push(this.peer);
      return peers;
    },
    current(): any {
      // A new conversation is opened by the npub typed; the mine lists it
      // by hex key once the first message is sent.
      const p = this.peer;
      return this.conversations.find(
        (c) => c.peer === p || (!!c.npub && c.npub === p)
      );
    },
    /**
     * Current epoch first (always there, and the default), then future
     * epochs inside the horizon that still have room.
     */
    epochOptions(): { label: string; value: number | null }[] {
      const nowS = Date.now() / 1000;
      const cur = this.epochs.find((e) => e.current);
      const current = {
        label: cur ? `Current epoch ${cur.epoch}` : "Current epoch",
        value: null,
      };
      return [
        current,
        ...this.sellable.map((e) => ({
          label: `Epoch ${e.epoch} · starts in ${fmtDuration(
            (e.starts_at ?? nowS) - nowS
          )} · ${fmtHashes(e.free_tih ?? 0)} free`,
          value: e.epoch,
        })),
      ];
    },
    /** Future epochs in the horizon with room left. */
    sellable(): SendEpoch[] {
      return this.epochs.filter(
        (e) => !e.current && e.in_window && (e.free_tih ?? 0) > 0
      );
    },
    /** Why the list holds only the current epoch, or "" when it doesn't. */
    epochWhy(): string {
      if (this.sellable.length) return "";
      const next = this.epochs.find((e) => !e.current);
      if (!next) {
        return "This mine doesn't sell by epoch, so hashes can't be dated.";
      }
      if (next.in_window) {
        return "Future epochs inside your horizon are sold out.";
      }
      const nowS = Date.now() / 1000;
      const h =
        this.horizonHours != null
          ? `your ${Math.round(this.horizonHours)} h horizon`
          : "your horizon";
      return (
        `Epoch ${next.epoch} starts in ` +
        `${fmtDuration((next.starts_at ?? nowS) - nowS)}, past ${h}. ` +
        "Raise the horizon on the Stock tab to send into it."
      );
    },
    /** The open conversation's messages, oldest first. */
    thread(): any[] {
      return [...(this.current?.messages || [])].sort(
        (a, b) => (a.created_at || 0) - (b.created_at || 0)
      );
    },
  },
  watch: {
    // Names for everyone listed, and for a new conversation's npub.
    profilePeers: {
      immediate: true,
      handler(peers: string[]) {
        loadProfiles(peers, this.inbox?.relays || []).then((n) => {
          if (n) this.profilesTick++;
        });
      },
    },
    hashesOpen(open: boolean) {
      if (open) this.loadEpochs();
    },
    // Keep the newest message in view when a thread opens or grows.
    "thread.length"() {
      this.$nextTick(this.scrollToEnd);
    },
  },
  methods: {
    fmtAgo,
    fmtHashes,
    fmtTime,
    /** The peer's Nostr profile name, or "". */
    nameFor(peer: string): string {
      void this.profilesTick;
      return profileName(peer);
    },
    short(npub: string) {
      return npub && npub.length > 24
        ? `${npub.slice(0, 14)}…${npub.slice(-8)}`
        : npub;
    },
    lastOf(c: any) {
      return c.messages?.[c.messages.length - 1];
    },
    preview(m: any) {
      if (!m) return "";
      const h = this.hashesOf(m.text);
      return (m.outgoing ? "You: " : "") + (h ? `Hashes ${h}` : m.text);
    },
    /** A NUT-18 payment payload (hashes sent over DM): its amount. */
    hashesOf(text: string): string | null {
      if (!text || text[0] !== "{") return null;
      try {
        const v = JSON.parse(text);
        if (!Array.isArray(v.proofs)) return null;
        const tih = v.proofs.reduce(
          (a: number, p: any) => a + (Number(p.amount) || 0),
          0
        );
        return `${fmtHashes(tih)}${v.memo ? ` · ${v.memo}` : ""}`;
      } catch {
        return null;
      }
    },
    scrollToEnd() {
      const el = this.$refs.thread as HTMLElement | undefined;
      if (el) el.scrollTop = el.scrollHeight;
    },
    async openPeer(peer: string) {
      this.peer = peer;
      const c = this.current;
      if (c) this.peer = c.peer;
      if (c?.unread) {
        await call(this.mint, "/api/inbox/read", {
          body: { peer: c.peer },
        }).catch(() => {});
        this.$emit("changed");
      }
    },
    /** Open a conversation with any npub (or hex key), new or not. */
    startNew() {
      const v = this.to.trim();
      const hex = /^[0-9a-f]{64}$/i.test(v);
      if (!hex && !/^npub1[02-9ac-hj-np-z]{58}$/.test(v)) {
        this.toError = "Not an npub";
        return;
      }
      this.to = "";
      this.toError = "";
      this.openPeer(hex ? v.toLowerCase() : v);
    },
    async reply() {
      const text = this.text.trim();
      if (!text) return;
      this.busy = "reply";
      try {
        await call(this.mint, "/api/inbox/reply", {
          body: { peer: this.peer, text },
        });
        this.text = "";
        this.$emit("changed");
      } catch (e: any) {
        this.$q.notify({
          type: "negative",
          message: e?.message || String(e),
          position: "top",
        });
      } finally {
        this.busy = "";
      }
    },
    /** Epochs from the mine's plan; none when epochs are off. */
    async loadEpochs() {
      try {
        const plan = await call(this.mint, "/api/plan");
        this.epochs = (plan?.upcoming || []).map((e: any) => ({
          epoch: Number(e.epoch),
          current: !!e.current,
          starts_at: e.starts_at,
          free_tih: e.free_tih,
          in_window: !!e.in_window,
        }));
        this.horizonHours =
          typeof plan?.horizon_hours === "number" ? plan.horizon_hours : null;
      } catch {
        this.epochs = [];
        this.horizonHours = null;
      }
      if (!this.epochOptions.some((o) => o.value === this.epoch)) {
        this.epoch = null;
      }
    },
    async sendHashes() {
      this.busy = "hashes";
      try {
        const body: Record<string, unknown> = {
          peer: this.peer,
          amount_tih: Math.round(Number(this.amount)),
          note: this.note.trim(),
        };
        if (this.epoch != null) body.epoch = this.epoch;
        await call(this.mint, "/api/inbox/send-hashes", { body });
        const sent = this.epoch;
        this.hashesOpen = false;
        this.note = "";
        this.epoch = null;
        this.$q.notify({
          message:
            sent != null ? `Hashes for epoch ${sent} sent` : "Hashes sent",
          position: "top",
        });
        this.$emit("changed");
      } catch (e: any) {
        this.$q.notify({
          type: "negative",
          message: e?.message || String(e),
          position: "top",
          timeout: 0,
          actions: [{ icon: "close", color: "white" }],
        });
      } finally {
        this.busy = "";
      }
    },
  },
});
</script>

<style lang="scss">
.op-thread {
  max-height: 55vh;
  overflow-y: auto;
}
.op-bubble {
  max-width: 85%;
  padding: 8px 12px;
  border-radius: 12px;
  background: rgba(128, 128, 128, 0.12);
}
.op-bubble-out {
  align-self: flex-end;
  background: rgba(128, 128, 128, 0.25);
}
.op-bubble-in {
  align-self: flex-start;
}
</style>
