#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum ThemePreference {
    #[default]
    System,
    Light,
    Dark,
    Black,
    Nord,
    Dracula,
    CatppuccinMocha,
    TokyoNight,
    GruvboxDark,
    CatppuccinLatte,
    SolarizedLight,
}
