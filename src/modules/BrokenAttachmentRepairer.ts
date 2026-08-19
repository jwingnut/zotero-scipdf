import { getString } from "../utils/locale";

/**
 * Why an item needs a fresh PDF.
 *
 * `no-pdf`       - the item has no PDF file attachment at all.
 * `missing-file` - the item has PDF attachments, but every one of them points
 *                  at a file that is no longer on disk.
 */
export type BrokenReason = "no-pdf" | "missing-file";

export interface RepairCandidate {
  item: Zotero.Item;
  reason: BrokenReason;
}

export interface RepairSummary {
  /** Regular items examined. */
  scanned: number;
  /** Items found without a readable PDF. */
  candidates: number;
  /** Items that gained a new PDF attachment. */
  repaired: number;
  /** Items looked up, but no PDF was available. */
  failed: number;
  /** Items with no DOI, URL or PMCID, so nothing to look up. */
  skipped: number;
}

export class BrokenAttachmentRepairer {
  /**
   * Zotero's own bulk lookup paces requests to a domain; the singular API used
   * below does not, so space the calls out ourselves.
   */
  private static readonly REQUEST_DELAY_MS = 1000;

  private static running = false;

  /**
   * Items that have no PDF we can actually open. An item keeping at least one
   * readable PDF is left alone, even if a sibling attachment is broken.
   */
  static async scan(items: Zotero.Item[]): Promise<RepairCandidate[]> {
    const candidates: RepairCandidate[] = [];
    for (const item of items) {
      const reason = await this.diagnose(item);
      if (reason) {
        candidates.push({ item, reason });
      }
    }
    return candidates;
  }

  private static async diagnose(
    item: Zotero.Item,
  ): Promise<BrokenReason | undefined> {
    if (!item.isRegularItem()) {
      return undefined;
    }

    // Link-mode `linked_url` attachments are bookmarks with no file behind
    // them, so they can never be broken in the sense we care about.
    const pdfs = Zotero.Items.get(item.getAttachments()).filter(
      (attachment) =>
        attachment.isPDFAttachment() &&
        (attachment.isStoredFileAttachment() ||
          attachment.isLinkedFileAttachment()),
    );

    if (pdfs.length === 0) {
      return "no-pdf";
    }
    for (const pdf of pdfs) {
      if (await pdf.fileExists()) {
        return undefined;
      }
    }
    return "missing-file";
  }

  /**
   * Look up a fresh PDF for every item that lacks a readable one.
   *
   * Nothing is ever deleted: a broken attachment is left exactly where it is
   * and the new download lands alongside it. That rules out
   * `Zotero.Attachments.addAvailableFiles()`, which drops any item that already
   * owns a PDF attachment record regardless of whether the file still exists.
   * The singular `addAvailableFile()` applies no such filter.
   */
  static async repair(items: Zotero.Item[]): Promise<RepairSummary> {
    const summary: RepairSummary = {
      scanned: items.filter((item) => item.isRegularItem()).length,
      candidates: 0,
      repaired: 0,
      failed: 0,
      skipped: 0,
    };

    if (this.running) {
      return summary;
    }
    this.running = true;

    const progress = new ztoolkit.ProgressWindow(getString("repair-title"), {
      closeOnClick: true,
      closeTime: -1,
    });
    progress.createLine({
      text: getString("repair-scanning", { args: { count: summary.scanned } }),
      progress: 0,
    });
    progress.show(-1);

    try {
      const candidates = await this.scan(items);
      summary.candidates = candidates.length;

      if (candidates.length === 0) {
        progress.changeLine({
          text: getString("repair-none"),
          type: "success",
          progress: 100,
        });
        return summary;
      }

      for (const [index, candidate] of candidates.entries()) {
        progress.changeLine({
          text: getString("repair-progress", {
            args: {
              index: index + 1,
              total: candidates.length,
              title: candidate.item.getDisplayTitle(),
            },
          }),
          progress: Math.round((index / candidates.length) * 100),
        });

        if (!this.hasIdentifier(candidate.item)) {
          summary.skipped++;
          continue;
        }

        try {
          const added = await Zotero.Attachments.addAvailableFile(
            candidate.item,
            // Custom HTML resolvers are excluded for the same reason as the
            // one-click download: they can be gated behind CAPTCHAs.
            { methods: ["doi", "url", "oa"] },
          );
          if (added) {
            summary.repaired++;
          } else {
            summary.failed++;
          }
        } catch (error) {
          summary.failed++;
          Zotero.logError(
            error instanceof Error ? error : new Error(String(error)),
          );
        }

        if (index < candidates.length - 1) {
          await this.delay(this.REQUEST_DELAY_MS);
        }
      }

      progress.changeLine({
        text: getString("repair-summary", {
          args: {
            repaired: summary.repaired,
            failed: summary.failed,
            skipped: summary.skipped,
          },
        }),
        type: summary.repaired > 0 ? "success" : "fail",
        progress: 100,
      });
      return summary;
    } finally {
      this.running = false;
      progress.startCloseTimer(5000);
    }
  }

  /** Mirrors Zotero's own eligibility fields for a file lookup. */
  private static hasIdentifier(item: Zotero.Item): boolean {
    return [
      item.getField("DOI"),
      item.getField("url"),
      item.getExtraField("DOI"),
      item.getField("PMCID"),
    ].some((value) => typeof value === "string" && value.length > 0);
  }

  private static delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
