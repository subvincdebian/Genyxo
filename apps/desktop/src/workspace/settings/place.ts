import { createContext, useContext } from "react";

export type Place = Readonly<{
  sub: string | null;
  open: (sub: string) => void;
  back: () => void;
}>;
export const PlaceContext = createContext<Place>({
  sub: null,
  open: () => {},
  back: () => {},
});
export const usePlace = () => useContext(PlaceContext);
