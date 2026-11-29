export {};

declare global {
  interface Window {
    XLSX?: {
      read(
        data: ArrayBuffer,
        options: { type: 'array'; cellDates: boolean },
      ): {
        SheetNames: string[];
        Sheets: Record<string, unknown>;
      };
      utils: {
        sheet_to_json<T>(
          sheet: unknown,
          options: { defval: null; raw: true },
        ): T[];
      };
    };
  }
}
