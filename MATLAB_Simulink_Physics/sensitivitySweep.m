% sensitivitySweep.m — Sensitivity analysis of viability across different Q10 kinetics
Q10vals = [1.5 2 2.5 3 4];
[t, T] = fridgeModel(120, 420, 32, 90, 720);

fig = figure('Color','w', 'Name', 'ColdChain Sensitivity Sweep', 'Position', [100 100 800 500]);
hold on
for q = Q10vals
    s = initState(); s.Q10 = q;
    V = zeros(size(t));
    for k = 1:numel(t)
        s = stepDamage(s, T(k), 1); V(k) = s.viability;
    end
    plot(t/60, V, 'LineWidth', 1.4, 'DisplayName', sprintf('Q_{10} = %.1f', q));
end
yline(50,'r--','Spoilage threshold'); legend show; grid on
xlabel('Time (hours)'); ylabel('Viability (%)');
title('Sensitivity of viability to degradation kinetics');

% Save figure for documentation
saveas(fig, 'sensitivitySweep_plot.png');
