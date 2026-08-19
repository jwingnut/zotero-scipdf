import { config } from "../../package.json";
import { getString } from "../utils/locale";
import { AvailablePDFDownloader } from "./AvailablePDFDownloader";
import { BrokenAttachmentRepairer } from "./BrokenAttachmentRepairer";
import { DefineABCLookup } from "./DefineABCLookup";
import { GoogleScholarLookup } from "./GoogleScholarLookup";

export class Common {
  private static preferencePaneID?: string;
  private static menuRegistrationIDs: string[] = [];

  static async registerPrefs() {
    if (this.preferencePaneID) {
      return;
    }

    const prefOptions = {
      pluginID: config.addonID,
      id: `${config.addonRef}-preferences`,
      src: "content/preferences.xhtml",
      label: getString("prefs-title"),
      image: "content/icons/sci-hub-logo.svg",
      scripts: ["content/scripts/preferences.js"],
    };
    this.preferencePaneID = await Zotero.PreferencePanes.register(prefOptions);
  }

  static registerRightClickMenuItem() {
    if (this.menuRegistrationIDs.length > 0) {
      return;
    }

    const menuIcon = `chrome://${config.addonRef}/content/icons/sci-hub-logo.svg`;

    const registeredID = Zotero.MenuManager.registerMenu({
      menuID: `${config.addonRef}-fetch-pdf`,
      pluginID: config.addonID,
      target: "main/library/item",
      menus: [
        {
          menuType: "menuitem",
          icon: menuIcon,
          onShowing: (_event, context) => {
            (context.menuElem as XULMenuItemElement).label =
              getString("menuitem-fetch");
            context.setVisible(
              context.items?.some((item) => item.isRegularItem()) ?? false,
            );
          },
          onCommand: (_event, context) => {
            void AvailablePDFDownloader.download(
              context.items?.filter((item) => item.isRegularItem()) ?? [],
            ).catch(logError);
          },
        },
        {
          menuType: "menuitem",
          icon: menuIcon,
          onShowing: (_event, context) => {
            (context.menuElem as XULMenuItemElement).label =
              getString("menuitem-repair");
            context.setVisible(
              context.items?.some((item) => item.isRegularItem()) ?? false,
            );
          },
          onCommand: (_event, context) => {
            void BrokenAttachmentRepairer.repair(
              context.items?.filter((item) => item.isRegularItem()) ?? [],
            ).catch(logError);
          },
        },
        {
          menuType: "menuitem",
          onShowing: (_event, context) => {
            const item = context.items?.filter((item) => item.isRegularItem());
            (context.menuElem as XULMenuItemElement).label =
              getString("menuitem-defineabc");
            context.setVisible(
              item?.length === 1 && DefineABCLookup.canOpen(item[0]),
            );
          },
          onCommand: (_event, context) => {
            const item = context.items?.filter((item) => item.isRegularItem());
            if (item?.length !== 1) {
              return;
            }
            try {
              DefineABCLookup.open(item[0]);
            } catch (error) {
              logError(error);
            }
          },
        },
        {
          menuType: "menuitem",
          onShowing: (_event, context) => {
            const item = context.items?.filter((item) => item.isRegularItem());
            (context.menuElem as XULMenuItemElement).label = getString(
              "menuitem-google-scholar",
            );
            context.setVisible(
              item?.length === 1 && GoogleScholarLookup.canOpen(item[0]),
            );
          },
          onCommand: (_event, context) => {
            const item = context.items?.filter((item) => item.isRegularItem());
            if (item?.length !== 1) {
              return;
            }
            try {
              GoogleScholarLookup.open(item[0]);
            } catch (error) {
              logError(error);
            }
          },
        },
      ],
    });

    if (!registeredID) {
      throw new Error("Failed to register the Sci-PDF item menu");
    }
    this.menuRegistrationIDs.push(registeredID);

    const collectionID = Zotero.MenuManager.registerMenu({
      menuID: `${config.addonRef}-repair-collection`,
      pluginID: config.addonID,
      target: "main/library/collection",
      menus: [
        {
          menuType: "menuitem",
          icon: menuIcon,
          onShowing: (_event, context) => {
            (context.menuElem as XULMenuItemElement).label = getString(
              "collectionmenuitem-repair",
            );
            context.setVisible(!!context.collectionTreeRow);
          },
          onCommand: (_event, context) => {
            const row = context.collectionTreeRow;
            if (!row) {
              return;
            }
            void (async () => {
              const items = (await row.getItems()) as Zotero.Item[];
              await BrokenAttachmentRepairer.repair(
                items.filter((item) => item.isRegularItem()),
              );
            })().catch(logError);
          },
        },
      ],
    });

    if (collectionID) {
      this.menuRegistrationIDs.push(collectionID);
    }

    const toolsID = Zotero.MenuManager.registerMenu({
      menuID: `${config.addonRef}-repair-library`,
      pluginID: config.addonID,
      target: "main/menubar/tools",
      menus: [
        {
          menuType: "menuitem",
          icon: menuIcon,
          onShowing: (_event, context) => {
            (context.menuElem as XULMenuItemElement).label = getString(
              "menutoolsitem-repair",
            );
            context.setVisible(context.tabType === "library");
          },
          onCommand: () => {
            void (async () => {
              const libraryID =
                Zotero.getActiveZoteroPane()?.getSelectedLibraryID() ??
                Zotero.Libraries.userLibraryID;
              const items = await Zotero.Items.getAll(libraryID, true, false);
              await BrokenAttachmentRepairer.repair(
                items.filter((item) => item.isRegularItem()),
              );
            })().catch(logError);
          },
        },
      ],
    });

    if (toolsID) {
      this.menuRegistrationIDs.push(toolsID);
    }
  }

  static unregister() {
    for (const id of this.menuRegistrationIDs) {
      Zotero.MenuManager?.unregisterMenu(id);
    }
    this.menuRegistrationIDs = [];
    if (this.preferencePaneID) {
      Zotero.PreferencePanes.unregister(this.preferencePaneID);
      this.preferencePaneID = undefined;
    }
  }
}

function logError(error: unknown) {
  Zotero.logError(error instanceof Error ? error : new Error(String(error)));
}
