% testEngine.m — Verify the core stepDamage model and latching logic
s = initState();
T = [4 4 4 30 30 30 30 30 4 4 4];       % cold → hot → cold
for k = 1:numel(T)
    s = stepDamage(s, T(k), 60);         % 60-min steps
    fprintf('T=%5.1f  dmg=%7.2f  viab=%5.1f  spoiled=%d\n', ...
             T(k), s.damage, s.viability, s.spoiled);
end
