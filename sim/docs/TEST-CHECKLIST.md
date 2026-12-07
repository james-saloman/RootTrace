# Inspector test checklist

1. Run `node sim/tests/check-sim.mjs`. It must print `ok`.
2. Open `index.html`, then open the browser console. It must stay free of errors.
3. Press **Reset to normal** before each section.

**(auto)** marks a rule that `tests/check-sim.mjs` also covers. The rest need a browser. All loads and times are demonstration values.

## Acceptance

| # | Do | Expect |
|---|----|--------|
| 1 | Click several components, then search a breaker (Ctrl/⌘K, type `breaker`). | **Role** shows name or acronym, live state, map, power sources and feeds. **About** holds what it does and why. **(auto)** |
| 2 | Pause, press **Both utilities lost**, select **Battery**. | **Now** card says On battery. Mini-map active path is purple. **(auto, sentence)** |
| 2b | Run 10 seconds or more. | The battery is holding with no load; generators carry the blocks. **(auto)** |
| 3 | Pause, select **Cooling switchboard**, press **Cooling switchboard outage**. | At once: pulsing "Tripped" breaker and a dashed outline around the dead area. |
| 4 | Reset. Open **If it is lost** for each row of the impact table below. | Components and effect match the table. **(auto)** |
| 5 | Click a feed chip, then a mini-map box. | Panel, mini-map and 3D camera move together. **‹** goes back, up to five steps. |
| 6 | Press **Preview in map**, run at 20x, then leave with **Exit preview**. Repeat with Esc. | Affected items turn grey and a "not a real event" notice shows. Top bar readings and event log stay real. The exit is never covered. **(auto, state unchanged)** |
| 7 | Switch light and dark theme, EPMS and BMS. | No missing colours and no console errors. |

## Impact table (normal state)

| Select | Chip | Expect |
|--------|------|--------|
| Busway | Critical | Data hall loses power. No backup. |
| Data hall transformer | Partial | Switchboard, busway and data hall interrupted; generator restores all. |
| Distribution panel | Partial | Seven building loads stay without power. |
| Utility A | Partial | Its substation, switchgear and meter go dark; the other side takes the load. |
| Cooling switchboard | Critical | Cooling plant loads stop; battery time and thermal storage time shown. |
| Chillers | Critical | Own load lost; thermal storage time shown. |

## Incident report

| Do | Expect |
|----|--------|
| In normal state, press **Incident report**. | Says there is no incident. Esc closes it and focus returns to the button. |
| **Transformer overload** and **Leak in data hall**, wait for the generator, open the report. | Plain summary, then two separate causes. Overload comes first, with the effects that followed. **(auto, rules)** |
| **Reset**, press **Generator fails to start**, then **Both utilities lost**, run at 20x. | Generator shows Failed to start. Report: utility loss first, generator failure joined once the data hall loses power. **(auto)** |
| Try each other **What if: faults** button, then click it again. | The button shows Active and repairs on the second click. The faulty item is red. **(auto, causes)** |
| Click a component chip in the report. | The report closes and the inspector opens on that component. |

## Other events

| Do | Expect |
|----|--------|
| **Both utilities lost**, select the data hall switchboard, run at 1x. | Amber transfer arc with a countdown, then gone once the generator takes over. **(auto)** |
| **Transformer overload**, select **Data hall transformer**. | Load percentage on the mini-map; amber loading bar. |
| **Leak in data hall**, open the leak detector. | Fault state and an event for that component. |

## Sidebar

- Each scenario keeps its name. While active it is highlighted and says what the next click does. **Battery UPS fault** takes three clicks: fail, close the bypass, repair.
- **Both utilities lost** also marks Utility A and B.
- The running tour button is highlighted until the inspector closes.
- **Reset to normal** stays at the bottom while the list scrolls, and clears every highlight.

## Role tab

- Four sections start closed. **If it is lost** shows its severity while closed.
- A section you open stays open while time runs and on the next component.
- More than four feeds fold into **+N more**. A tripped feed stays visible.
- Title, state and tabs stay on screen while scrolling.
- The **Alarms** tab shows how many events are unacknowledged.

## Readings tab

- UPS shows **Battery** first; transformer shows **Temperature** first; generator shows **Engine** first. **(auto)**
- Each tile has a value and unit. A changing value shows ▲ or ▼ for one tick.
- Bars appear only where the model has a limit, with the limit written below. **(auto)**
- After a control action while paused, power values update at once.

## Alarms tab

- Run **Transformer overload** for 60 seconds, then open the data hall transformer's **Alarms**.
- Only this component's events and its breakers' events are listed.
- Overload, high temperature and trip events show **Likely cause**. Cleared events do not. **(auto)**
- A cleared event repeats the wording of the alarm it clears. **(auto)**
- **ACK** dims the row here and in the bottom log.

## Keyboard and screen reader

- Tab reaches every button. Hidden panels and the collapsed sidebar are skipped.
- Left and right arrows change inspector tabs without moving the camera.
- After a chip click, focus is on the new component's name. After closing, it is on **Search**.
- A dialog or search blocks the page behind it; Esc closes it and focus returns.
- Ctrl/⌘K can select any breaker, then the **Control** tab opens or closes it.
- Screen reader: selecting reads the component and its state once. It is read again only when the state changes.
- Screen reader: the mini-map reads as one image with upstream and downstream lists; new events are read once.
- Reduced motion: flow stops moving and arrows show direction.

## Layout

Check at 1600, 1366, 1024 and 800 px wide.

- Under 1024 px the inspector is a bottom sheet and the mini-map sits above the written role text.
- Alarm and preview notices stack and cover no camera control.
- On a touch device, buttons, tabs and chips are easy to hit.
