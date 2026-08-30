function s = stepDamage(s, T, dt)
% One time-step of the viability model.
%   T  : temperature in °C
%   dt : time step in MINUTES

    % Heat damage — Arrhenius / Q10 kinetics
    if T > s.Tref
        s.damage = s.damage + s.Q10^((T - s.Tref)/10) * dt;
    end

    % Freeze damage — separate counter (many vaccines die on freezing)
    if T < s.Tfreeze
        s.freezeMin = s.freezeMin + dt;
    end

    s.viability = max(0, 100*(1 - s.damage/s.DMAX));

    % LATCH — once true, never false again
    s.spoiled = s.spoiled || s.viability < 50 || s.freezeMin > s.FREEZEMAX;
end
