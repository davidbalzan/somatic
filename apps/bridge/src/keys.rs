//! Parse key combos such as "CmdOrCtrl+Shift+T" into enigo keys.
use enigo::Key;

#[derive(Debug, PartialEq)]
pub struct Combo {
    pub modifiers: Vec<Key>,
    pub key: Key,
}

pub fn parse(combo: &str) -> Result<Combo, String> {
    let parts: Vec<&str> = combo.split('+').map(str::trim).collect();
    // "+" itself as the main key: "Cmd++" splits into ["Cmd", "", ""].
    let (mods, last) = if combo.ends_with("++") || combo == "+" {
        (&parts[..parts.len().saturating_sub(2)], "+")
    } else {
        let (last, mods) = parts.split_last().ok_or("empty combo")?;
        (mods, *last)
    };
    let modifiers = mods.iter().map(|m| modifier(m)).collect::<Result<Vec<_>, _>>()?;
    Ok(Combo { modifiers, key: key(last)? })
}

fn modifier(name: &str) -> Result<Key, String> {
    Ok(match name.to_ascii_lowercase().as_str() {
        "cmd" | "command" | "meta" | "super" | "win" => Key::Meta,
        "ctrl" | "control" => Key::Control,
        "alt" | "option" | "opt" => Key::Alt,
        "shift" => Key::Shift,
        "cmdorctrl" | "commandorcontrol" => {
            if cfg!(target_os = "macos") { Key::Meta } else { Key::Control }
        }
        other => return Err(format!("unknown modifier \"{other}\"")),
    })
}

fn key(name: &str) -> Result<Key, String> {
    let lower = name.to_ascii_lowercase();
    if let Some(n) = lower.strip_prefix('f').and_then(|n| n.parse::<u8>().ok()) {
        return function_key(n).ok_or_else(|| format!("unsupported function key F{n}"));
    }
    Ok(match lower.as_str() {
        "left" => Key::LeftArrow,
        "right" => Key::RightArrow,
        "up" => Key::UpArrow,
        "down" => Key::DownArrow,
        "enter" | "return" => Key::Return,
        "escape" | "esc" => Key::Escape,
        "tab" => Key::Tab,
        "space" => Key::Space,
        "backspace" => Key::Backspace,
        "delete" | "del" => Key::Delete,
        "home" => Key::Home,
        "end" => Key::End,
        "pageup" => Key::PageUp,
        "pagedown" => Key::PageDown,
        _ => {
            let mut chars = name.chars();
            match (chars.next(), chars.next()) {
                (Some(c), None) => Key::Unicode(c.to_ascii_lowercase()),
                _ => return Err(format!("unknown key \"{name}\"")),
            }
        }
    })
}

fn function_key(n: u8) -> Option<Key> {
    Some(match n {
        1 => Key::F1, 2 => Key::F2, 3 => Key::F3, 4 => Key::F4, 5 => Key::F5, 6 => Key::F6,
        7 => Key::F7, 8 => Key::F8, 9 => Key::F9, 10 => Key::F10, 11 => Key::F11, 12 => Key::F12,
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_common_combos() {
        assert_eq!(parse("Alt+Left").unwrap(), Combo { modifiers: vec![Key::Alt], key: Key::LeftArrow });
        assert_eq!(parse("Cmd+[").unwrap(), Combo { modifiers: vec![Key::Meta], key: Key::Unicode('[') });
        assert_eq!(parse("Ctrl+Shift+T").unwrap().key, Key::Unicode('t'));
        assert_eq!(parse("F5").unwrap(), Combo { modifiers: vec![], key: Key::F5 });
        assert_eq!(parse("Cmd++").unwrap(), Combo { modifiers: vec![Key::Meta], key: Key::Unicode('+') });
        assert!(parse("Hyper+X").is_err());
        assert!(parse("Ctrl+Banana").is_err());
    }
}
