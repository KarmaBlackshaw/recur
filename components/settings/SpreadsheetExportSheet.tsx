import React, { forwardRef, useImperativeHandle, useRef } from "react";
import { AppBottomSheet, CONTENT_HEIGHT_SNAP, type AppBottomSheetRef } from "@/components/ui/AppBottomSheet";
import { SpreadsheetExportContent } from "@/components/settings/SpreadsheetExportContent";

export interface SpreadsheetExportSheetRef {
  present: () => void;
}

export const SpreadsheetExportSheet = forwardRef<SpreadsheetExportSheetRef>(function SpreadsheetExportSheet(_props, ref) {
  const sheetRef = useRef<AppBottomSheetRef>(null);

  useImperativeHandle(ref, () => ({
    present: () => sheetRef.current?.present(),
  }));

  return (
    <AppBottomSheet ref={sheetRef} title="Export spreadsheet" snapPoints={CONTENT_HEIGHT_SNAP}>
      <SpreadsheetExportContent />
    </AppBottomSheet>
  );
});
